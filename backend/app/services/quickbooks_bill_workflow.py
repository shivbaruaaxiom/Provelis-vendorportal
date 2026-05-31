from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.enums import (
    AttachmentType,
    MatchStatus,
    PurchaseOrderLineStatus,
    PurchaseOrderStatus,
    VendorInvoiceStatus,
)
from app.models.invoice_lifecycle_event import InvoiceLifecycleEvent
from app.models.quickbooks_bill import QuickbooksBill
from app.models.quickbooks_bill_line import QuickbooksBillLine
from app.models.quickbooks_purchase_order import QuickbooksPurchaseOrder
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.vendor import Vendor
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_invoice_file import VendorInvoiceFile
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.services.quickbooks_client import QuickbooksClient, QuickbooksClientError
from app.services.storage import AzureBlobStorageService, StorageServiceError

logger = logging.getLogger(__name__)


class QuickbooksBillWorkflowError(Exception):
    def __init__(self, detail: str, *, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass(slots=True)
class QuickbooksBillWorkflowResult:
    invoice_id: UUID
    qb_bill_id: str
    status: str
    realm_id: str
    data: dict[str, Any]


class QuickbooksBillWorkflowService:
    def __init__(
        self,
        *,
        db: Session,
        quickbooks_client: QuickbooksClient,
        storage_service: AzureBlobStorageService | None = None,
    ) -> None:
        self._db = db
        self._quickbooks_client = quickbooks_client
        self._storage_service = storage_service

    def _record_invoice_lifecycle_event(
        self,
        *,
        invoice_id: UUID,
        event_type: str,
        event_at: datetime,
        actor_type: str,
        internal_title: str,
        internal_detail: str | None = None,
        vendor_title: str | None = None,
        vendor_detail: str | None = None,
        metadata: dict[str, object] | None = None,
    ) -> None:
        self._db.add(
            InvoiceLifecycleEvent(
                invoice_id=invoice_id,
                event_type=event_type,
                actor_type=actor_type,
                event_at=event_at,
                internal_title=internal_title,
                internal_detail=internal_detail,
                vendor_title=vendor_title,
                vendor_detail=vendor_detail,
                metadata_json=metadata,
            )
        )

    def create_bill_for_validated_invoice(
        self,
        *,
        invoice_id: UUID,
    ) -> QuickbooksBillWorkflowResult:
        invoice = (
            self._db.query(VendorInvoice)
            .options(
                joinedload(VendorInvoice.vendor).selectinload(Vendor.terms),
                joinedload(VendorInvoice.files),
                joinedload(VendorInvoice.lines).joinedload(VendorInvoiceLine.po_line),
                joinedload(VendorInvoice.lines).joinedload(VendorInvoiceLine.worker),
            )
            .filter(VendorInvoice.invoice_id == invoice_id)
            .first()
        )
        if invoice is None:
            raise QuickbooksBillWorkflowError("Vendor invoice not found.", status_code=404)
        if invoice.status != VendorInvoiceStatus.VALIDATED:
            raise QuickbooksBillWorkflowError(
                "Only validated invoices can be sent to QuickBooks.",
                status_code=409,
            )
        if invoice.qb_bill_id:
            raise QuickbooksBillWorkflowError(
                f"Invoice already has a QuickBooks bill: {invoice.qb_bill_id}.",
                status_code=409,
            )
        if not invoice.lines:
            raise QuickbooksBillWorkflowError(
                "Validated invoice has no lines to bill.",
                status_code=400,
            )
        if invoice.vendor is None or not invoice.vendor.qb_vendor_id:
            raise QuickbooksBillWorkflowError(
                "Invoice vendor is missing a QuickBooks vendor ID.",
                status_code=400,
            )

        connection = self._quickbooks_client.get_active_connection()
        existing_bill_payload = self._find_existing_quickbooks_bill_for_invoice(
            realm_id=connection.realm_id,
            invoice=invoice,
        )
        billable_lines = self._validate_billable_lines(
            invoice.lines,
            skip_remaining_amount_check=existing_bill_payload is not None,
        )
        if existing_bill_payload is None:
            payload = self._build_qbo_payload(invoice=invoice, billable_lines=billable_lines)
            logger.debug("QB bill payload: %s", json.dumps(payload, default=str))
            response = self._quickbooks_client.request_company_json(
                method="POST",
                realm_id=connection.realm_id,
                company_path="/bill",
                json_body=payload,
            )
            if not isinstance(response, dict):
                raise QuickbooksBillWorkflowError(
                    "QuickBooks returned an unexpected bill payload.",
                    status_code=502,
                )

            bill_payload = response.get("Bill")
            if not isinstance(bill_payload, dict):
                raise QuickbooksBillWorkflowError(
                    "QuickBooks bill response is missing the Bill object.",
                    status_code=502,
                )
        else:
            bill_payload = existing_bill_payload
            response = {"Bill": bill_payload, "reconciled_existing_bill": True}

        qb_bill_id = self._required_str(bill_payload.get("Id"), "Bill.Id")
        persisted_bill = self._persist_bill_response(
            invoice=invoice,
            bill_payload=bill_payload,
            source_lines=billable_lines,
        )
        attachment_result = self._upload_bill_attachment_if_available(
            invoice=invoice,
            realm_id=connection.realm_id,
            qb_bill_id=persisted_bill.qb_bill_id,
        )
        touched_purchase_orders = self._apply_po_consumption(source_lines=billable_lines)
        po_update_results: list[dict[str, object]] = []
        if existing_bill_payload is None:
            po_update_results = self._push_po_updates_to_quickbooks(
                realm_id=connection.realm_id,
                purchase_orders=touched_purchase_orders,
            )

        workflow_event_at = (
            persisted_bill.qb_created_at
            or persisted_bill.synced_at
            or datetime.now(UTC)
        )
        invoice.qb_bill_id = persisted_bill.qb_bill_id
        invoice.status = VendorInvoiceStatus.QB_CREATED
        invoice.approved_at = invoice.approved_at or workflow_event_at
        self._record_invoice_lifecycle_event(
            invoice_id=invoice.invoice_id,
            event_type="INVOICE_APPROVED",
            event_at=workflow_event_at,
            actor_type="AXIOM",
            internal_title="Invoice approved",
            internal_detail="Axiom approved the invoice for billing.",
            vendor_title="Invoice approved",
            vendor_detail="Your invoice was approved for billing.",
        )
        self._record_invoice_lifecycle_event(
            invoice_id=invoice.invoice_id,
            event_type="QB_BILL_CREATED",
            event_at=workflow_event_at,
            actor_type="SYSTEM",
            internal_title="QuickBooks bill created",
            internal_detail="A consolidated bill was created and linked to the invoice.",
            vendor_title="QuickBooks bill created",
            vendor_detail="A QuickBooks bill was created for this invoice.",
            metadata={"qb_bill_id": persisted_bill.qb_bill_id},
        )
        if touched_purchase_orders:
            self._record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="PURCHASE_ORDERS_UPDATED",
                event_at=workflow_event_at,
                actor_type="SYSTEM",
                internal_title="Related purchase orders updated",
                internal_detail="The related purchase orders were updated after bill creation.",
                metadata={"po_count": len(touched_purchase_orders)},
            )
        successful_po_sync_count = sum(
            1 for result in po_update_results if result.get("updated") is True
        )
        failed_po_sync_results = [
            result for result in po_update_results if result.get("updated") is not True
        ]
        if failed_po_sync_results:
            logger.warning(
                "QuickBooks bill %s was created, but PO sync-back failed for invoice %s: %s",
                qb_bill_id,
                invoice.invoice_id,
                failed_po_sync_results,
            )
        if successful_po_sync_count > 0:
            self._record_invoice_lifecycle_event(
                invoice_id=invoice.invoice_id,
                event_type="PURCHASE_ORDERS_SYNCED_TO_QB",
                event_at=workflow_event_at,
                actor_type="SYSTEM",
                internal_title="Purchase orders synced to QuickBooks",
                internal_detail="Closed purchase orders were synced back to QuickBooks.",
                metadata={"synced_po_count": successful_po_sync_count},
            )

        try:
            self._db.commit()
        except SQLAlchemyError as exc:
            self._db.rollback()
            raise QuickbooksBillWorkflowError(
                "QuickBooks bill creation succeeded, but local persistence failed. "
                f"QuickBooks bill {qb_bill_id} remains the source of truth; run bill sync "
                "to reconcile local state before retrying this invoice.",
                status_code=500,
            ) from exc
        if po_update_results:
            response["po_updates"] = po_update_results
        if attachment_result is not None:
            response["attachment"] = attachment_result
        return QuickbooksBillWorkflowResult(
            invoice_id=invoice.invoice_id,
            qb_bill_id=persisted_bill.qb_bill_id,
            status=invoice.status.value,
            realm_id=connection.realm_id,
            data=response,
        )

    def _find_existing_quickbooks_bill_for_invoice(
        self,
        *,
        realm_id: str,
        invoice: VendorInvoice,
    ) -> dict[str, Any] | None:
        private_note = self._escape_qbo_query_literal(self._build_private_note(invoice=invoice))
        doc_number = self._escape_qbo_query_literal(invoice.vendor_invoice_number or "")
        raw_bills = self._query_quickbooks_bills(
            realm_id=realm_id,
            where_clause=f"PrivateNote = '{private_note}'",
        )
        target_note = self._build_private_note(invoice=invoice)
        for raw_bill in raw_bills:
            if not isinstance(raw_bill, dict):
                continue
            if self._extract_str(raw_bill.get("PrivateNote")) == target_note:
                return raw_bill

        raw_bills = self._query_quickbooks_bills(
            realm_id=realm_id,
            where_clause=f"DocNumber = '{doc_number}'",
        )
        for raw_bill in raw_bills:
            if not isinstance(raw_bill, dict):
                continue
            if self._extract_str(raw_bill.get("DocNumber")) == invoice.vendor_invoice_number:
                return raw_bill
        return None

    def _query_quickbooks_bills(
        self,
        *,
        realm_id: str,
        where_clause: str,
    ) -> list[dict[str, Any]]:
        query = f"SELECT * FROM Bill WHERE {where_clause} MAXRESULTS 10"
        payload = self._quickbooks_client.request_company_json(
            method="GET",
            realm_id=realm_id,
            company_path="/query",
            query={"query": query},
        )
        if not isinstance(payload, dict):
            return []
        query_response = payload.get("QueryResponse", {})
        if not isinstance(query_response, dict):
            return []
        raw_bills = query_response.get("Bill", [])
        if isinstance(raw_bills, dict):
            raw_bills = [raw_bills]
        if not isinstance(raw_bills, list):
            return []
        return [raw_bill for raw_bill in raw_bills if isinstance(raw_bill, dict)]

    def _validate_billable_lines(
        self,
        lines: list[VendorInvoiceLine],
        *,
        skip_remaining_amount_check: bool = False,
    ) -> list[VendorInvoiceLine]:
        billable_lines = sorted(
            lines,
            key=lambda line: (
                line.week_start or date.min,
                line.week_end or date.min,
                str(line.invoice_line_id),
            ),
        )
        for line in billable_lines:
            if line.match_status not in {MatchStatus.MATCHED, MatchStatus.EXCEPTION_APPROVED}:
                raise QuickbooksBillWorkflowError(
                    f"Invoice line {line.invoice_line_id} has not been approved for billing.",
                    status_code=409,
                )
            if not line.qb_po_line_id or line.po_line is None:
                raise QuickbooksBillWorkflowError(
                    f"Invoice line {line.invoice_line_id} is missing a matched PO line.",
                    status_code=409,
                )
            if (
                not skip_remaining_amount_check
                and line.po_line.remaining_amount is not None
                and line.line_amount > line.po_line.remaining_amount
            ):
                raise QuickbooksBillWorkflowError(
                    f"Invoice line {line.invoice_line_id} exceeds the remaining PO amount.",
                    status_code=409,
                )
            item_ref = self._derive_item_ref(line)
            if item_ref is None:
                raise QuickbooksBillWorkflowError(
                    f"Invoice line {line.invoice_line_id} is missing a QuickBooks item reference.",
                    status_code=400,
                )
            self._validate_linked_bill_line_against_po(line)
        return billable_lines

    def _validate_linked_bill_line_against_po(self, line: VendorInvoiceLine) -> None:
        po_line = line.po_line
        if po_line is None:
            return

        billed_hours = self._quantize_amount(line.hours_billed)
        po_hours = self._quantize_amount(po_line.hours_authorized or Decimal("0.00"))
        billed_rate = self._quantize_rate(line.pay_rate)
        po_rate = self._quantize_rate(po_line.pay_rate or Decimal("0.00"))
        billed_amount = self._quantize_amount(line.line_amount)
        po_amount = self._quantize_amount(po_line.expected_amount or Decimal("0.00"))

        mismatches: list[str] = []
        if billed_hours != po_hours:
            mismatches.append(
                f"hours {billed_hours:.2f} != PO {po_hours:.2f}"
            )
        if billed_rate != po_rate:
            mismatches.append(
                f"rate {billed_rate:.2f} != PO {po_rate:.2f}"
            )
        if billed_amount != po_amount:
            mismatches.append(
                f"amount {billed_amount:.2f} != PO {po_amount:.2f}"
            )

        if mismatches:
            raise QuickbooksBillWorkflowError(
                "Invoice line "
                f"{line.invoice_line_id} cannot be linked to QuickBooks PO line "
                f"{po_line.qb_po_line_id} because the approved values differ from the "
                f"PO source of truth ({'; '.join(mismatches)}).",
                status_code=409,
            )

    def _build_qbo_payload(
        self,
        *,
        invoice: VendorInvoice,
        billable_lines: list[VendorInvoiceLine],
    ) -> dict[str, object]:
        txn_date = self._derive_bill_txn_date(invoice)
        payload: dict[str, object] = {
            "VendorRef": {"value": invoice.vendor.qb_vendor_id},
            "TxnDate": txn_date.isoformat(),
            "DocNumber": invoice.vendor_invoice_number,
            "PrivateNote": self._build_private_note(invoice=invoice),
            "GlobalTaxCalculation": "TaxExcluded",
            "Line": [self._build_qbo_line(line) for line in billable_lines],
        }
        bill_linked_transactions = self._build_bill_linked_transactions(billable_lines)
        if bill_linked_transactions:
            payload["LinkedTxn"] = bill_linked_transactions
        due_date = self._derive_bill_due_date(invoice=invoice, txn_date=txn_date)
        if due_date is not None:
            payload["DueDate"] = due_date.isoformat()
        if invoice.currency_code:
            payload["CurrencyRef"] = {"value": invoice.currency_code}
        return payload

    def _build_qbo_line(self, line: VendorInvoiceLine) -> dict[str, object]:
        po_line = line.po_line
        item_ref = self._derive_item_ref(line)
        linked_transactions = self._build_linked_transactions(po_line)
        detail: dict[str, object] = {
            "ItemRef": {"value": item_ref},
            "Qty": self._decimal_to_float(line.hours_billed),
            "UnitPrice": self._decimal_to_float(line.pay_rate),
        }
        tax_code_ref = (
            self._normalize_optional_string(po_line.qb_tax_code_ref if po_line else None)
            or self._normalize_optional_string(
                line.worker.qb_tax_code_ref if line.worker else None
            )
            or "NON"
        )
        detail["TaxCodeRef"] = {"value": tax_code_ref}

        # Native PO traceability in QuickBooks requires each bill line to carry
        # the originating PO Id and PO line Id via LinkedTxn. QuickBooks still
        # validates the linked line values against the referenced PO line.
        payload = {
            "DetailType": "ItemBasedExpenseLineDetail",
            "Amount": self._decimal_to_float(line.line_amount),
            "Description": self._build_line_description(line),
            "ItemBasedExpenseLineDetail": detail,
        }
        if linked_transactions:
            payload["LinkedTxn"] = linked_transactions
        return payload

    def _persist_bill_response(
        self,
        *,
        invoice: VendorInvoice,
        bill_payload: dict[str, Any],
        source_lines: list[VendorInvoiceLine],
    ) -> QuickbooksBill:
        qb_bill_id = self._required_str(bill_payload.get("Id"), "Bill.Id")
        existing_bill = self._db.get(QuickbooksBill, qb_bill_id)
        normalized_bill = self._normalize_bill(
            raw_bill=bill_payload,
            invoice=invoice,
        )

        if existing_bill is None:
            bill = QuickbooksBill(**normalized_bill)
            self._db.add(bill)
            self._db.flush()
        else:
            bill = existing_bill
            for field_name, value in normalized_bill.items():
                setattr(bill, field_name, value)

        raw_lines = bill_payload.get("Line", [])
        if not isinstance(raw_lines, list):
            raw_lines = []

        existing_lines = {line.qb_bill_line_id: line for line in bill.lines}
        persisted_line_ids: set[str] = set()

        for index, source_line in enumerate(source_lines):
            raw_line = raw_lines[index] if index < len(raw_lines) and isinstance(raw_lines[index], dict) else {}
            qb_line_token = self._extract_str(raw_line.get("Id")) or str(index + 1)
            qb_bill_line_id = f"{qb_bill_id}:{qb_line_token}"
            values = self._normalize_bill_line(
                qb_bill_id=qb_bill_id,
                qb_bill_line_id=qb_bill_line_id,
                invoice=invoice,
                invoice_line=source_line,
                raw_line=raw_line,
            )
            existing = existing_lines.get(qb_bill_line_id)
            if existing is None:
                self._db.add(QuickbooksBillLine(**values))
            else:
                for field_name, value in values.items():
                    setattr(existing, field_name, value)
            persisted_line_ids.add(qb_bill_line_id)

        for qb_bill_line_id, existing in existing_lines.items():
            if qb_bill_line_id not in persisted_line_ids:
                self._db.delete(existing)

        return bill

    def _apply_po_consumption(
        self,
        *,
        source_lines: list[VendorInvoiceLine],
    ) -> list[QuickbooksPurchaseOrder]:
        touched_po_ids: set[str] = set()
        for line in source_lines:
            po_line = line.po_line
            if po_line is None:
                continue
            billed_amount = po_line.billed_amount or Decimal("0.00")
            remaining_amount = po_line.remaining_amount
            if remaining_amount is None and po_line.expected_amount is not None:
                remaining_amount = po_line.expected_amount - billed_amount

            po_line.billed_amount = self._quantize_amount(billed_amount + line.line_amount)
            if remaining_amount is not None:
                po_line.remaining_amount = self._quantize_amount(remaining_amount - line.line_amount)
                if po_line.remaining_amount <= Decimal("0.00"):
                    po_line.remaining_amount = Decimal("0.00")
                    po_line.line_status = PurchaseOrderLineStatus.BILLED
                else:
                    po_line.line_status = PurchaseOrderLineStatus.PARTIALLY_BILLED
            else:
                po_line.line_status = PurchaseOrderLineStatus.PARTIALLY_BILLED
            touched_po_ids.add(po_line.qb_po_id)

        if not touched_po_ids:
            return []

        purchase_orders = (
            self._db.query(QuickbooksPurchaseOrder)
            .options(joinedload(QuickbooksPurchaseOrder.lines))
            .filter(QuickbooksPurchaseOrder.qb_po_id.in_(touched_po_ids))
            .all()
        )
        for purchase_order in purchase_orders:
            line_statuses = {line.line_status for line in purchase_order.lines}
            if line_statuses and all(
                status in {PurchaseOrderLineStatus.BILLED, PurchaseOrderLineStatus.CLOSED}
                for status in line_statuses
            ):
                purchase_order.status = PurchaseOrderStatus.CLOSED
            elif any(
                status in {PurchaseOrderLineStatus.PARTIALLY_BILLED, PurchaseOrderLineStatus.BILLED}
                for status in line_statuses
            ):
                purchase_order.status = PurchaseOrderStatus.PARTIALLY_BILLED
            else:
                purchase_order.status = PurchaseOrderStatus.OPEN
        return purchase_orders

    def _push_po_updates_to_quickbooks(
        self,
        *,
        realm_id: str,
        purchase_orders: list[QuickbooksPurchaseOrder],
    ) -> list[dict[str, object]]:
        results: list[dict[str, object]] = []
        for purchase_order in purchase_orders:
            if purchase_order.status != PurchaseOrderStatus.CLOSED:
                continue
            try:
                response = self._quickbooks_client.request_company_json(
                    method="POST",
                    realm_id=realm_id,
                    company_path="/purchaseorder",
                    json_body=self._build_purchase_order_update_payload(
                        purchase_order=purchase_order
                    ),
                )
                results.append(
                    {
                        "qb_po_id": purchase_order.qb_po_id,
                        "status": purchase_order.status.value,
                        "updated": True,
                    }
                )
                if isinstance(response, dict):
                    raw_purchase_order = response.get("PurchaseOrder")
                    if isinstance(raw_purchase_order, dict):
                        self._apply_purchase_order_update_response(
                            purchase_order=purchase_order,
                            raw_purchase_order=raw_purchase_order,
                        )
            except Exception as exc:
                results.append(
                    {
                        "qb_po_id": purchase_order.qb_po_id,
                        "status": purchase_order.status.value,
                        "updated": False,
                        "error": str(exc),
                    }
                )
        return results

    def _build_purchase_order_update_payload(
        self,
        *,
        purchase_order: QuickbooksPurchaseOrder,
    ) -> dict[str, object]:
        if not purchase_order.qb_sync_token:
            raise QuickbooksBillWorkflowError(
                f"Purchase order {purchase_order.qb_po_id} is missing a QuickBooks sync token.",
                status_code=409,
            )
        if not purchase_order.qb_vendor_ref:
            raise QuickbooksBillWorkflowError(
                f"Purchase order {purchase_order.qb_po_id} is missing a QuickBooks vendor reference.",
                status_code=409,
            )

        payload: dict[str, object] = {
            "Id": purchase_order.qb_object_id or purchase_order.qb_po_id,
            "SyncToken": purchase_order.qb_sync_token,
            "DocNumber": purchase_order.qb_doc_number or purchase_order.po_number,
            "VendorRef": {"value": purchase_order.qb_vendor_ref},
            "sparse": False,
            "POStatus": self._map_purchase_order_status_for_update(purchase_order.status),
            "Line": [
                self._build_purchase_order_update_line(line=line)
                for line in sorted(
                    purchase_order.lines,
                    key=lambda line: (
                        line.qb_line_num if line.qb_line_num is not None else 0,
                        line.qb_po_line_id,
                    ),
                )
            ],
        }
        if purchase_order.currency_code:
            payload["CurrencyRef"] = {"value": purchase_order.currency_code}
        if purchase_order.qb_txn_date is not None:
            payload["TxnDate"] = purchase_order.qb_txn_date.isoformat()
        if purchase_order.qb_expected_date is not None:
            payload["ExpectedDate"] = purchase_order.qb_expected_date.isoformat()
        if purchase_order.qb_private_note:
            payload["PrivateNote"] = purchase_order.qb_private_note

        vendor_addr = self._parse_json_object(purchase_order.qb_vendor_addr_json)
        if vendor_addr is not None:
            payload["VendorAddr"] = vendor_addr
        ship_addr = self._parse_json_object(purchase_order.qb_ship_addr_json)
        if ship_addr is not None:
            payload["ShipAddr"] = ship_addr
        return payload

    def _build_purchase_order_update_line(
        self,
        *,
        line: QuickbooksPurchaseOrderLine,
    ) -> dict[str, object]:
        detail: dict[str, object] = {}
        if line.qb_item_ref:
            detail["ItemRef"] = {"value": line.qb_item_ref}
        if line.qb_customer_ref:
            detail["CustomerRef"] = {"value": line.qb_customer_ref}
        if line.qb_class_ref:
            detail["ClassRef"] = {"value": line.qb_class_ref}
        if line.qb_tax_code_ref:
            detail["TaxCodeRef"] = {"value": line.qb_tax_code_ref}
        if line.hours_authorized is not None:
            detail["Qty"] = self._decimal_to_float(line.hours_authorized)
        if line.pay_rate is not None:
            detail["UnitPrice"] = self._decimal_to_float(line.pay_rate)

        raw_line_id = line.qb_line_object_id or self._extract_purchase_order_line_token(
            line.qb_po_line_id
        )
        payload: dict[str, object] = {
            "Id": raw_line_id,
            "DetailType": line.qb_detail_type or "ItemBasedExpenseLineDetail",
            "Amount": self._decimal_to_float(
                line.qb_line_amount
                or line.expected_amount
                or Decimal("0.00")
            ),
            "ItemBasedExpenseLineDetail": detail,
        }
        if line.qb_description:
            payload["Description"] = line.qb_description
        if line.qb_line_num is not None:
            payload["LineNum"] = line.qb_line_num
        return payload

    def _apply_purchase_order_update_response(
        self,
        *,
        purchase_order: QuickbooksPurchaseOrder,
        raw_purchase_order: dict[str, Any],
    ) -> None:
        metadata = raw_purchase_order.get("MetaData")
        purchase_order.qb_sync_token = self._extract_str(raw_purchase_order.get("SyncToken"))
        purchase_order.qb_po_status = self._extract_str(raw_purchase_order.get("POStatus"))
        purchase_order.qb_last_updated_at = self._extract_metadata_datetime(
            metadata,
            "LastUpdatedTime",
        )
        purchase_order.synced_at = datetime.now(UTC)

    @staticmethod
    def _map_purchase_order_status_for_update(status: PurchaseOrderStatus) -> str:
        if status == PurchaseOrderStatus.CLOSED:
            return "Closed"
        return "Open"

    @staticmethod
    def _extract_purchase_order_line_token(qb_po_line_id: str) -> str:
        if ":" not in qb_po_line_id:
            return qb_po_line_id
        return qb_po_line_id.split(":", 1)[1]

    def _upload_bill_attachment_if_available(
        self,
        *,
        invoice: VendorInvoice,
        realm_id: str,
        qb_bill_id: str,
    ) -> dict[str, object] | None:
        invoice_file = self._select_invoice_pdf(invoice.files)
        if invoice_file is None:
            return None
        if self._storage_service is None:
            return {
                "uploaded": False,
                "reason": "storage_service_unavailable",
                "file_id": str(invoice_file.invoice_file_id),
            }

        try:
            file_bytes = self._storage_service.download_attachment(
                bucket_name=invoice_file.bucket_name,
                storage_path=invoice_file.storage_path,
            )
            response = self._quickbooks_client.upload_company_file(
                realm_id=realm_id,
                metadata={
                    "AttachableRef": [
                        {
                            "EntityRef": {
                                "type": "Bill",
                                "value": qb_bill_id,
                            }
                        }
                    ],
                    "FileName": invoice_file.file_name,
                    "ContentType": invoice_file.content_type
                    or "application/octet-stream",
                },
                file_name=invoice_file.file_name,
                file_content=file_bytes,
                content_type=invoice_file.content_type or "application/octet-stream",
            )
            return {
                "uploaded": True,
                "file_id": str(invoice_file.invoice_file_id),
                "data": response,
            }
        except (QuickbooksClientError, StorageServiceError) as exc:
            return {
                "uploaded": False,
                "file_id": str(invoice_file.invoice_file_id),
                "error": str(exc),
            }

    @staticmethod
    def _select_invoice_pdf(files: list[VendorInvoiceFile]) -> VendorInvoiceFile | None:
        active_files = [
            file
            for file in files
            if getattr(file, "is_active", True)
            and getattr(file, "attachment_type", None) == AttachmentType.INVOICE_PDF
        ]
        if not active_files:
            return None
        primary_file = next(
            (file for file in active_files if getattr(file, "is_primary", False)),
            None,
        )
        if primary_file is not None:
            return primary_file
        return sorted(
            active_files,
            key=lambda file: (
                getattr(file, "uploaded_at", datetime.min.replace(tzinfo=UTC)),
                getattr(file, "created_at", datetime.min.replace(tzinfo=UTC)),
            ),
            reverse=True,
        )[0]

    @staticmethod
    def _parse_json_object(value: str | None) -> dict[str, object] | None:
        if not value:
            return None
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return None
        return parsed if isinstance(parsed, dict) else None

    def _normalize_bill(
        self,
        *,
        raw_bill: dict[str, Any],
        invoice: VendorInvoice,
    ) -> dict[str, object]:
        currency_ref = raw_bill.get("CurrencyRef")
        metadata = raw_bill.get("MetaData")
        ap_account_ref = raw_bill.get("APAccountRef")
        memo_obj = raw_bill.get("Memo")
        memo_value = self._extract_nested_str(memo_obj, "value")
        return {
            "qb_bill_id": self._required_str(raw_bill.get("Id"), "Bill.Id"),
            "invoice_id": invoice.invoice_id,
            "vendor_id": invoice.vendor_id,
            "doc_number": self._extract_str(raw_bill.get("DocNumber")),
            "qb_vendor_ref": self._extract_nested_str(raw_bill.get("VendorRef"), "value"),
            "txn_date": self._extract_date(raw_bill.get("TxnDate")),
            "due_date": self._extract_date(raw_bill.get("DueDate")),
            "currency_code": self._extract_nested_str(currency_ref, "value") or "USD",
            "total_amount": self._extract_decimal(raw_bill.get("TotalAmt")),
            "balance_amount": self._extract_decimal(raw_bill.get("Balance")),
            "private_note": self._extract_str(raw_bill.get("PrivateNote")),
            "memo": memo_value or self._extract_str(raw_bill.get("Memo")),
            "qb_ap_account_ref": self._extract_nested_str(ap_account_ref, "value"),
            "qb_ap_account_name": self._extract_nested_str(ap_account_ref, "name"),
            "qb_sales_term_ref": self._extract_nested_str(
                raw_bill.get("SalesTermRef"),
                "value",
            ),
            "qb_total_tax": self._extract_decimal(
                self._extract_nested_value(raw_bill.get("TxnTaxDetail"), "TotalTax")
            ),
            "qb_global_tax_calculation": self._extract_str(
                raw_bill.get("GlobalTaxCalculation")
            ),
            "qb_sync_token": self._extract_str(raw_bill.get("SyncToken")),
            "qb_created_at": self._extract_metadata_datetime(metadata, "CreateTime"),
            "qb_last_updated_at": self._extract_metadata_datetime(metadata, "LastUpdatedTime"),
            "qb_vendor_addr_json": self._dump_json(raw_bill.get("VendorAddr")),
            "qb_tax_detail_json": self._dump_json(raw_bill.get("TxnTaxDetail")),
            "synced_at": datetime.now(UTC),
            "raw_payload_json": self._dump_json(raw_bill),
        }

    def _normalize_bill_line(
        self,
        *,
        qb_bill_id: str,
        qb_bill_line_id: str,
        invoice: VendorInvoice,
        invoice_line: VendorInvoiceLine,
        raw_line: dict[str, Any],
    ) -> dict[str, object]:
        detail_type = self._extract_str(raw_line.get("DetailType"))
        account_ref = self._extract_line_nested_ref(raw_line, "AccountBasedExpenseLineDetail", "AccountRef")
        item_ref = self._extract_line_nested_ref(raw_line, "ItemBasedExpenseLineDetail", "ItemRef")
        tax_code_ref = (
            self._extract_line_nested_ref(raw_line, "AccountBasedExpenseLineDetail", "TaxCodeRef")
            or self._extract_line_nested_ref(raw_line, "ItemBasedExpenseLineDetail", "TaxCodeRef")
        )
        return {
            "qb_bill_line_id": qb_bill_line_id,
            "qb_bill_id": qb_bill_id,
            "invoice_id": invoice.invoice_id,
            "invoice_line_id": invoice_line.invoice_line_id,
            "qb_po_line_id": invoice_line.qb_po_line_id,
            "vendor_id": invoice.vendor_id,
            "worker_id": invoice_line.worker_id,
            "candidate_name_snapshot": invoice_line.candidate_name_snapshot,
            "week_start": invoice_line.week_start,
            "week_end": invoice_line.week_end,
            "hours_billed": invoice_line.hours_billed,
            "pay_rate": invoice_line.pay_rate,
            "line_amount": self._extract_decimal(raw_line.get("Amount")) or invoice_line.line_amount,
            "qb_line_num": self._extract_int(raw_line.get("LineNum")),
            "qb_detail_type": detail_type,
            "qb_item_ref": item_ref,
            "qb_account_ref": account_ref,
            "qb_tax_code_ref": tax_code_ref,
            "qb_description": self._extract_str(raw_line.get("Description")),
            "synced_at": datetime.now(UTC),
            "raw_payload_json": self._dump_json(raw_line),
        }

    def _build_private_note(self, *, invoice: VendorInvoice) -> str:
        return (
            f"Portal invoice {invoice.vendor_invoice_number} | "
            f"invoice_id={invoice.invoice_id}"
        )

    def _derive_bill_txn_date(self, invoice: VendorInvoice) -> date:
        if invoice.submitted_at is not None:
            return invoice.submitted_at.date()
        if invoice.invoice_date is not None:
            return invoice.invoice_date
        return date.today()

    def _derive_bill_due_date(self, *, invoice: VendorInvoice, txn_date: date) -> date | None:
        """Return txn_date + payment_terms_days from the vendor's active terms, or None."""
        vendor = invoice.vendor
        if vendor is None:
            return None
        vendor_terms = getattr(vendor, "terms", None) or []
        for term in vendor_terms:
            if term.is_active and term.payment_terms_days is not None:
                return txn_date + timedelta(days=term.payment_terms_days)
        return None

    def _build_linked_transactions(
        self,
        po_line: QuickbooksPurchaseOrderLine | None,
    ) -> list[dict[str, str]]:
        if po_line is None:
            return []
        linked_txn = {
            "TxnId": self._extract_purchase_order_object_id(po_line),
            "TxnType": "PurchaseOrder",
        }
        line_token = getattr(
            po_line,
            "qb_line_object_id",
            None,
        ) or self._extract_purchase_order_line_token(po_line.qb_po_line_id)
        if line_token:
            linked_txn["TxnLineId"] = line_token
        return [linked_txn]

    def _build_bill_linked_transactions(
        self,
        lines: list[VendorInvoiceLine],
    ) -> list[dict[str, str]]:
        linked_transactions: list[dict[str, str]] = []
        seen_po_ids: set[str] = set()
        for line in lines:
            po_line = line.po_line
            if po_line is None or not po_line.qb_po_id or po_line.qb_po_id in seen_po_ids:
                continue
            linked_transactions.append(
                {
                    "TxnId": self._extract_purchase_order_object_id(po_line),
                    "TxnType": "PurchaseOrder",
                }
            )
            seen_po_ids.add(po_line.qb_po_id)
        return linked_transactions

    @staticmethod
    def _extract_purchase_order_object_id(
        po_line: QuickbooksPurchaseOrderLine,
    ) -> str:
        purchase_order = getattr(po_line, "purchase_order", None)
        if purchase_order is not None and getattr(purchase_order, "qb_object_id", None):
            return purchase_order.qb_object_id
        if "|" in po_line.qb_po_id:
            return po_line.qb_po_id.rsplit("|", 1)[-1]
        return po_line.qb_po_id

    def _build_line_description(self, line: VendorInvoiceLine) -> str:
        parts = [line.candidate_name_snapshot or "Worker"]
        if line.week_start and line.week_end:
            parts.append(f"WEEK: {line.week_start.isoformat()} to {line.week_end.isoformat()}")
        parts.append(f"{self._quantize_amount(line.hours_billed):.2f} hrs x {self._quantize_rate(line.pay_rate):.2f}")
        if line.qb_po_line_id:
            parts.append(f"PO LINE: {line.qb_po_line_id}")
        return " | ".join(parts)

    def _derive_item_ref(self, line: VendorInvoiceLine) -> str | None:
        po_line = line.po_line
        if po_line and po_line.qb_item_ref:
            return self._normalize_optional_string(po_line.qb_item_ref)
        if line.worker and line.worker.qb_item_id:
            return self._normalize_optional_string(line.worker.qb_item_id)
        return None

    @staticmethod
    def _extract_line_nested_ref(
        raw_line: dict[str, Any],
        detail_key: str,
        ref_key: str,
    ) -> str | None:
        detail = raw_line.get(detail_key)
        if not isinstance(detail, dict):
            return None
        ref = detail.get(ref_key)
        if not isinstance(ref, dict):
            return None
        return QuickbooksBillWorkflowService._extract_str(ref.get("value"))

    @staticmethod
    def _extract_nested_str(value: object, child_key: str) -> str | None:
        if not isinstance(value, dict):
            return None
        child = value.get(child_key)
        return QuickbooksBillWorkflowService._extract_str(child)

    @staticmethod
    def _extract_nested_value(value: object, child_key: str) -> object | None:
        if not isinstance(value, dict):
            return None
        return value.get(child_key)

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text_value = str(value).strip()
        return text_value or None

    @staticmethod
    def _escape_qbo_query_literal(value: str) -> str:
        return value.replace("\\", "\\\\").replace("'", "\\'")

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text_value = QuickbooksBillWorkflowService._extract_str(value)
        if text_value is None:
            raise QuickbooksBillWorkflowError(
                f"{field_name} is required in the QuickBooks payload.",
                status_code=502,
            )
        return text_value

    @staticmethod
    def _extract_decimal(value: object) -> Decimal | None:
        if value is None:
            return None
        try:
            return Decimal(str(value))
        except Exception:
            return None

    @staticmethod
    def _extract_int(value: object) -> int | None:
        if value is None:
            return None
        try:
            return int(value)
        except Exception:
            return None

    @staticmethod
    def _extract_date(value: object) -> date | None:
        if not isinstance(value, str):
            return None
        try:
            return date.fromisoformat(value)
        except ValueError:
            return None

    @staticmethod
    def _extract_metadata_datetime(metadata: object, field_name: str) -> datetime | None:
        if not isinstance(metadata, dict):
            return None
        raw_value = metadata.get(field_name)
        if not isinstance(raw_value, str):
            return None
        try:
            return datetime.fromisoformat(raw_value)
        except ValueError:
            return None

    @staticmethod
    def _dump_json(value: object) -> dict | list | None:
        if value is None:
            return None
        try:
            if isinstance(value, (dict, list)):
                return value
            return None
        except Exception:
            return None

    @staticmethod
    def _quantize_amount(value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.01"))

    @staticmethod
    def _quantize_rate(value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.01"))

    @staticmethod
    def _decimal_to_float(value: Decimal) -> float:
        return float(value)

    @staticmethod
    def _normalize_optional_string(value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

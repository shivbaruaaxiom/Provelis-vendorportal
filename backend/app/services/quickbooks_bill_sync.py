from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.models.enums import QuickbooksSyncTriggerSource
from app.models.quickbooks_bill import QuickbooksBill
from app.models.quickbooks_bill_line import QuickbooksBillLine
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.models.worker import Worker
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_sync import (
    QuickbooksSyncCounts,
    QuickbooksSyncResult,
    QuickbooksSyncRunner,
)


class QuickbooksBillSyncService:
    ENTITY_NAME = "Bill"
    PAGE_SIZE = 100
    INCREMENTAL_OVERLAP = timedelta(minutes=10)
    INVOICE_ID_PATTERN = re.compile(r"invoice_id=([0-9a-fA-F-]{36})")
    WEEK_PATTERN = re.compile(
        r"WEEK:\s*(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})"
    )
    PRODUCTION_WEEK_PATTERN = re.compile(
        r"(?<!\d)(\d{2})/(\d{2})-(\d{2})/(\d{2})/(\d{4})(?!\d)"
    )

    def __init__(
        self,
        *,
        db: Session,
        quickbooks_client: QuickbooksClient,
        sync_runner: QuickbooksSyncRunner,
    ) -> None:
        self._db = db
        self._quickbooks_client = quickbooks_client
        self._sync_runner = sync_runner

    def sync_bills(
        self,
        *,
        trigger_source: QuickbooksSyncTriggerSource = QuickbooksSyncTriggerSource.MANUAL,
        full_sync: bool = False,
    ) -> QuickbooksSyncResult:
        return self._sync_runner.run(
            entity_name=self.ENTITY_NAME,
            trigger_source=trigger_source,
            operation=lambda: self._sync_bills(full_sync=full_sync),
        )

    def _sync_bills(self, *, full_sync: bool = False) -> QuickbooksSyncCounts:
        counts = QuickbooksSyncCounts()
        connection = self._quickbooks_client.get_active_connection()
        qb_environment = self._normalize_environment(
            getattr(connection, "environment", None)
        )
        qb_realm_id = self._required_str(
            getattr(connection, "realm_id", None),
            "QuickBooks connection realm_id",
        )
        updated_since = None if full_sync else self._get_incremental_sync_start(
            qb_realm_id=qb_realm_id,
        )

        raw_bills = self._fetch_all_bills(
            connection=connection,
            updated_since=updated_since,
        )
        counts.fetched = len(raw_bills)
        if not raw_bills:
            return counts

        raw_bill_ids = {
            raw_id
            for raw_id in (self._extract_str(raw_bill.get("Id")) for raw_bill in raw_bills)
            if raw_id
        }
        scoped_bill_ids = {
            self._build_scoped_qb_id(
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                raw_id=raw_id,
            )
            for raw_id in raw_bill_ids
        }
        qb_vendor_ids = {
            qb_vendor_id
            for qb_vendor_id in (
                self._extract_nested_str(raw_bill.get("VendorRef"), "value")
                for raw_bill in raw_bills
            )
            if qb_vendor_id
        }
        invoice_ids = self._collect_invoice_ids(raw_bills)
        linked_po_keys = self._collect_linked_po_keys(
            raw_bills,
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
        )
        qb_item_ids = self._collect_bill_item_refs(raw_bills)

        vendor_lookup = self._build_vendor_lookup(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_vendor_ids=qb_vendor_ids,
        )
        existing_bill_lookup = self._build_bill_lookup(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_object_ids=raw_bill_ids,
            qb_bill_ids=scoped_bill_ids,
        )
        existing_line_lookup = self._build_bill_line_lookup(qb_bill_ids=scoped_bill_ids)
        po_line_lookup = self._build_po_line_lookup(linked_po_keys)
        worker_by_qb_item_id = self._build_worker_lookup(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_item_ids=qb_item_ids,
        )
        invoice_lookup, invoice_line_by_po_line = self._build_invoice_lookups(invoice_ids)

        for raw_bill in raw_bills:
            vendor = self._resolve_vendor_from_lookup(raw_bill, vendor_lookup)
            normalized_bill = self._normalize_bill(
                raw_bill=raw_bill,
                vendor_id=vendor.vendor_id,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            existing_bill = existing_bill_lookup.get(normalized_bill["qb_object_id"])
            if existing_bill is None:
                existing_bill = existing_bill_lookup.get(normalized_bill["qb_bill_id"])

            bill_inserted = existing_bill is None
            if existing_bill is None:
                bill = QuickbooksBill(**normalized_bill)
                self._db.add(bill)
                counts.inserted += 1
            else:
                bill = existing_bill
                if existing_bill.qb_bill_id != normalized_bill["qb_bill_id"]:
                    self._delete_bill_lines_for_bill_id(existing_bill.qb_bill_id)
                if self._apply_updates(existing_bill, normalized_bill):
                    counts.updated += 1

            invoice_id = normalized_bill.get("invoice_id")
            invoice = invoice_lookup.get(invoice_id) if invoice_id else None
            if invoice is not None and invoice.qb_bill_id != normalized_bill["qb_bill_id"]:
                invoice.qb_bill_id = normalized_bill["qb_bill_id"]
            lines_changed = self._sync_bill_lines(
                raw_bill=raw_bill,
                bill_id=normalized_bill["qb_bill_id"],
                vendor_id=vendor.vendor_id,
                invoice=invoice,
                existing_line_lookup=existing_line_lookup,
                worker_by_qb_item_id=worker_by_qb_item_id,
                po_line_lookup=po_line_lookup,
                invoice_line_by_po_line=invoice_line_by_po_line,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            if lines_changed and not bill_inserted:
                counts.updated += 1

            existing_bill_lookup[normalized_bill["qb_bill_id"]] = bill
            existing_bill_lookup[normalized_bill["qb_object_id"]] = bill

        return counts

    def _fetch_all_bills(
        self,
        *,
        connection,
        updated_since: datetime | None = None,
    ) -> list[dict[str, object]]:
        start_position = 1
        bills: list[dict[str, object]] = []
        where_clause = ""
        if updated_since is not None:
            where_clause = (
                " WHERE MetaData.LastUpdatedTime >= "
                f"'{self._format_qbo_datetime(updated_since)}'"
            )

        while True:
            payload = self._quickbooks_client.request_company_json(
                method="GET",
                realm_id=connection.realm_id,
                company_path="/query",
                query={
                    "query": (
                        f"SELECT * FROM Bill{where_clause} "
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("Bill", [])
            if not isinstance(batch, list):
                batch = []

            bills.extend(bill for bill in batch if isinstance(bill, dict))
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return bills

    def _get_incremental_sync_start(
        self,
        *,
        qb_realm_id: str,
    ) -> datetime | None:
        sync_state = (
            self._db.query(QuickbooksSyncState)
            .filter(
                QuickbooksSyncState.realm_id == qb_realm_id,
                QuickbooksSyncState.entity_name == self.ENTITY_NAME,
            )
            .first()
        )
        if sync_state is None or sync_state.last_successful_sync_at is None:
            return None
        return sync_state.last_successful_sync_at - self.INCREMENTAL_OVERLAP

    def _build_vendor_lookup(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_vendor_ids: set[str],
    ) -> dict[str, Vendor]:
        if not qb_vendor_ids:
            return {}
        vendors = (
            self._db.query(Vendor)
            .filter(
                Vendor.qb_vendor_id.in_(qb_vendor_ids),
                sa.or_(
                    sa.and_(
                        Vendor.qb_environment == qb_environment,
                        Vendor.qb_realm_id == qb_realm_id,
                    ),
                    sa.and_(
                        Vendor.qb_environment.is_(None),
                        Vendor.qb_realm_id.is_(None),
                    ),
                ),
            )
            .all()
        )
        exact: dict[str, Vendor] = {}
        legacy: dict[str, Vendor] = {}
        for vendor in vendors:
            if not vendor.qb_vendor_id:
                continue
            if vendor.qb_environment == qb_environment and vendor.qb_realm_id == qb_realm_id:
                exact[vendor.qb_vendor_id] = vendor
            elif vendor.qb_environment is None and vendor.qb_realm_id is None:
                legacy.setdefault(vendor.qb_vendor_id, vendor)
        return {**legacy, **exact}

    def _build_bill_lookup(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_object_ids: set[str],
        qb_bill_ids: set[str],
    ) -> dict[str, QuickbooksBill]:
        match_clauses = []
        combined_bill_ids = (qb_bill_ids or set()) | (qb_object_ids or set())
        if combined_bill_ids:
            match_clauses.append(QuickbooksBill.qb_bill_id.in_(combined_bill_ids))
        if qb_object_ids:
            match_clauses.append(
                sa.and_(
                    QuickbooksBill.qb_environment == qb_environment,
                    QuickbooksBill.qb_realm_id == qb_realm_id,
                    QuickbooksBill.qb_object_id.in_(qb_object_ids),
                )
            )

        bills: list[QuickbooksBill] = []
        if match_clauses:
            bills = (
                self._db.query(QuickbooksBill)
                .filter(sa.or_(*match_clauses))
                .all()
            )
        lookup: dict[str, QuickbooksBill] = {}
        for bill in bills:
            lookup[bill.qb_bill_id] = bill
            if bill.qb_object_id:
                lookup[bill.qb_object_id] = bill
        return lookup

    def _build_bill_line_lookup(self, *, qb_bill_ids: set[str]) -> dict[str, QuickbooksBillLine]:
        if not qb_bill_ids:
            return {}
        return {
            line.qb_bill_line_id: line
            for line in self._db.query(QuickbooksBillLine)
            .filter(QuickbooksBillLine.qb_bill_id.in_(qb_bill_ids))
            .all()
        }

    def _build_po_line_lookup(
        self,
        linked_po_keys: set[tuple[str, str]],
    ) -> dict[tuple[str, str], QuickbooksPurchaseOrderLine]:
        if not linked_po_keys:
            return {}
        po_ids = {po_id for po_id, _line_id in linked_po_keys}
        line_ids = {line_id for _po_id, line_id in linked_po_keys}
        lines = (
            self._db.query(QuickbooksPurchaseOrderLine)
            .filter(
                QuickbooksPurchaseOrderLine.qb_po_id.in_(po_ids),
                QuickbooksPurchaseOrderLine.qb_line_object_id.in_(line_ids),
            )
            .all()
        )
        return {
            (line.qb_po_id, line.qb_line_object_id): line
            for line in lines
            if line.qb_line_object_id is not None
        }

    def _build_worker_lookup(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_item_ids: set[str],
    ) -> dict[str, Worker]:
        if not qb_item_ids:
            return {}
        workers = (
            self._db.query(Worker)
            .filter(
                Worker.qb_item_id.in_(qb_item_ids),
                sa.or_(
                    sa.and_(
                        Worker.qb_environment == qb_environment,
                        Worker.qb_realm_id == qb_realm_id,
                    ),
                    sa.and_(
                        Worker.qb_environment.is_(None),
                        Worker.qb_realm_id.is_(None),
                    ),
                ),
            )
            .all()
        )
        lookup: dict[str, Worker] = {}
        for worker in workers:
            if not worker.qb_item_id:
                continue
            if worker.qb_environment == qb_environment and worker.qb_realm_id == qb_realm_id:
                lookup[worker.qb_item_id] = worker
            elif worker.qb_environment is None and worker.qb_realm_id is None:
                lookup.setdefault(worker.qb_item_id, worker)
        return lookup

    def _build_invoice_lookups(
        self,
        invoice_ids: set[UUID],
    ) -> tuple[dict[UUID, VendorInvoice], dict[str, VendorInvoiceLine]]:
        if not invoice_ids:
            return {}, {}
        invoices = (
            self._db.query(VendorInvoice)
            .filter(VendorInvoice.invoice_id.in_(invoice_ids))
            .all()
        )
        lines = (
            self._db.query(VendorInvoiceLine)
            .filter(VendorInvoiceLine.invoice_id.in_(invoice_ids))
            .all()
        )
        return (
            {invoice.invoice_id: invoice for invoice in invoices},
            {line.qb_po_line_id: line for line in lines if line.qb_po_line_id is not None},
        )

    def _resolve_vendor_from_lookup(
        self, raw_bill: dict[str, object], vendor_lookup: dict[str, Vendor]
    ) -> Vendor:
        vendor_ref = raw_bill.get("VendorRef")
        if not isinstance(vendor_ref, dict):
            raise ValueError("QuickBooks Bill is missing VendorRef.")
        qb_vendor_id = self._extract_str(vendor_ref.get("value"))
        if qb_vendor_id is None:
            raise ValueError("QuickBooks Bill VendorRef.value is missing.")

        vendor = vendor_lookup.get(qb_vendor_id)
        if vendor is None:
            raise ValueError(
                f"No local vendor found for QuickBooks Bill VendorRef.value={qb_vendor_id}."
            )
        return vendor

    def _normalize_bill(
        self,
        *,
        raw_bill: dict[str, object],
        vendor_id,
        qb_environment: str,
        qb_realm_id: str,
    ) -> dict[str, object]:
        currency_ref = raw_bill.get("CurrencyRef")
        metadata = raw_bill.get("MetaData")
        memo_obj = raw_bill.get("Memo")
        ap_account_ref = raw_bill.get("APAccountRef")
        raw_qb_bill_id = self._required_str(raw_bill.get("Id"), "Bill.Id")
        return {
            "qb_bill_id": self._build_scoped_qb_id(
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                raw_id=raw_qb_bill_id,
            ),
            "invoice_id": self._extract_invoice_id(raw_bill),
            "vendor_id": vendor_id,
            "doc_number": self._extract_str(raw_bill.get("DocNumber")),
            "qb_vendor_ref": self._extract_nested_str(raw_bill.get("VendorRef"), "value"),
            "qb_object_id": raw_qb_bill_id,
            "qb_realm_id": qb_realm_id,
            "txn_date": self._extract_date(raw_bill.get("TxnDate")),
            "due_date": self._extract_date(raw_bill.get("DueDate")),
            "currency_code": self._extract_nested_str(currency_ref, "value") or "USD",
            "total_amount": self._extract_decimal(raw_bill.get("TotalAmt")),
            "balance_amount": self._extract_decimal(raw_bill.get("Balance")),
            "private_note": self._extract_str(raw_bill.get("PrivateNote")),
            "memo": self._extract_nested_str(memo_obj, "value")
            or self._extract_str(raw_bill.get("Memo")),
            "qb_ap_account_ref": self._extract_nested_str(ap_account_ref, "value"),
            "qb_ap_account_name": self._extract_nested_str(ap_account_ref, "name"),
            "qb_sales_term_ref": self._extract_nested_str(raw_bill.get("SalesTermRef"), "value"),
            "qb_total_tax": self._extract_decimal(
                self._extract_nested_value(raw_bill.get("TxnTaxDetail"), "TotalTax")
            ),
            "qb_global_tax_calculation": self._extract_str(raw_bill.get("GlobalTaxCalculation")),
            "qb_sync_token": self._extract_str(raw_bill.get("SyncToken")),
            "qb_environment": qb_environment,
            "qb_created_at": self._extract_metadata_datetime(metadata, "CreateTime"),
            "qb_last_updated_at": self._extract_metadata_datetime(metadata, "LastUpdatedTime"),
            "qb_vendor_addr_json": self._dump_json(raw_bill.get("VendorAddr")),
            "qb_tax_detail_json": self._dump_json(raw_bill.get("TxnTaxDetail")),
            "synced_at": datetime.now(UTC),
            "raw_payload_json": self._dump_json(raw_bill),
        }

    def _sync_bill_lines(
        self,
        *,
        raw_bill: dict[str, object],
        bill_id: str,
        vendor_id,
        invoice: VendorInvoice | None,
        existing_line_lookup: dict[str, QuickbooksBillLine],
        worker_by_qb_item_id: dict[str, Worker],
        po_line_lookup: dict[tuple[str, str], QuickbooksPurchaseOrderLine],
        invoice_line_by_po_line: dict[str, VendorInvoiceLine],
        qb_environment: str,
        qb_realm_id: str,
    ) -> bool:
        changed = False
        for raw_line in self._extract_lines(raw_bill):
            values = self._normalize_bill_line(
                raw_line=raw_line,
                bill_id=bill_id,
                vendor_id=vendor_id,
                invoice=invoice,
                worker_by_qb_item_id=worker_by_qb_item_id,
                po_line_lookup=po_line_lookup,
                invoice_line_by_po_line=invoice_line_by_po_line,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            existing_line = existing_line_lookup.get(values["qb_bill_line_id"])
            if existing_line is None:
                line = QuickbooksBillLine(**values)
                self._db.add(line)
                existing_line_lookup[line.qb_bill_line_id] = line
                changed = True
                continue
            if self._apply_updates(existing_line, values):
                changed = True
        return changed

    def _delete_bill_lines_for_bill_id(self, qb_bill_id: str) -> int:
        return (
            self._db.query(QuickbooksBillLine)
            .filter(QuickbooksBillLine.qb_bill_id == qb_bill_id)
            .delete(synchronize_session=False)
        )

    def _normalize_bill_line(
        self,
        *,
        raw_line: dict[str, object],
        bill_id: str,
        vendor_id,
        invoice: VendorInvoice | None,
        worker_by_qb_item_id: dict[str, Worker],
        po_line_lookup: dict[tuple[str, str], QuickbooksPurchaseOrderLine],
        invoice_line_by_po_line: dict[str, VendorInvoiceLine],
        qb_environment: str,
        qb_realm_id: str,
    ) -> dict[str, object]:
        raw_line_id = self._extract_str(raw_line.get("Id")) or self._extract_str(
            raw_line.get("LineNum")
        ) or "0"
        linked_po_id, linked_po_line_id = self._extract_purchase_order_link(raw_line)
        scoped_po_id = (
            self._build_scoped_qb_id(
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                raw_id=linked_po_id,
            )
            if linked_po_id
            else None
        )
        po_line = (
            po_line_lookup.get((scoped_po_id, linked_po_line_id))
            if scoped_po_id and linked_po_line_id
            else None
        )
        qb_po_line_id = po_line.qb_po_line_id if po_line is not None else None
        invoice_line = (
            invoice_line_by_po_line.get(qb_po_line_id) if qb_po_line_id is not None else None
        )
        detail = raw_line.get("ItemBasedExpenseLineDetail")
        if not isinstance(detail, dict):
            detail = {}
        qb_item_ref = self._extract_nested_str(detail.get("ItemRef"), "value")
        worker = getattr(po_line, "worker", None) or (
            worker_by_qb_item_id.get(qb_item_ref) if qb_item_ref else None
        )
        week_start, week_end = self._extract_week_range(
            self._extract_str(raw_line.get("Description"))
        )

        return {
            "qb_bill_line_id": f"{bill_id}:{raw_line_id}",
            "qb_bill_id": bill_id,
            "invoice_id": getattr(invoice, "invoice_id", None),
            "invoice_line_id": getattr(invoice_line, "invoice_line_id", None),
            "qb_po_line_id": qb_po_line_id,
            "vendor_id": vendor_id,
            "worker_id": getattr(po_line, "worker_id", None) or getattr(worker, "worker_id", None),
            "candidate_name_snapshot": getattr(po_line, "candidate_name_snapshot", None)
            or getattr(worker, "display_name", None),
            "week_start": getattr(po_line, "week_start", None) or week_start,
            "week_end": getattr(po_line, "week_end", None) or week_end,
            "hours_billed": self._extract_decimal(detail.get("Qty")),
            "pay_rate": self._extract_decimal(detail.get("UnitPrice")),
            "line_amount": self._extract_decimal(raw_line.get("Amount")),
            "qb_line_num": self._extract_int(raw_line.get("LineNum")),
            "qb_line_object_id": raw_line_id,
            "qb_detail_type": self._extract_str(raw_line.get("DetailType")),
            "qb_item_ref": qb_item_ref,
            "qb_account_ref": self._extract_line_nested_ref(
                raw_line,
                "AccountBasedExpenseLineDetail",
                "AccountRef",
            ),
            "qb_tax_code_ref": self._extract_nested_str(detail.get("TaxCodeRef"), "value"),
            "qb_billable_status": self._extract_str(detail.get("BillableStatus")),
            "qb_linked_txn_id": linked_po_id,
            "qb_linked_txn_type": "PurchaseOrder" if linked_po_id else None,
            "qb_linked_txn_line_id": linked_po_line_id,
            "qb_description": self._extract_str(raw_line.get("Description")),
            "qb_environment": qb_environment,
            "qb_realm_id": qb_realm_id,
            "synced_at": datetime.now(UTC),
            "raw_payload_json": self._dump_json(raw_line),
        }

    def _collect_invoice_ids(self, raw_bills: list[dict[str, object]]) -> set[UUID]:
        invoice_ids: set[UUID] = set()
        for raw_bill in raw_bills:
            invoice_id = self._extract_invoice_id(raw_bill)
            if invoice_id is not None:
                invoice_ids.add(invoice_id)
        return invoice_ids

    def _collect_bill_item_refs(self, raw_bills: list[dict[str, object]]) -> set[str]:
        refs: set[str] = set()
        for raw_bill in raw_bills:
            for raw_line in self._extract_lines(raw_bill):
                detail = raw_line.get("ItemBasedExpenseLineDetail")
                if not isinstance(detail, dict):
                    continue
                item_ref = self._extract_nested_str(detail.get("ItemRef"), "value")
                if item_ref:
                    refs.add(item_ref)
        return refs

    def _collect_linked_po_keys(
        self,
        raw_bills: list[dict[str, object]],
        *,
        qb_environment: str,
        qb_realm_id: str,
    ) -> set[tuple[str, str]]:
        keys: set[tuple[str, str]] = set()
        for raw_bill in raw_bills:
            for raw_line in self._extract_lines(raw_bill):
                po_id, po_line_id = self._extract_purchase_order_link(raw_line)
                if po_id and po_line_id:
                    keys.add(
                        (
                            self._build_scoped_qb_id(
                                qb_environment=qb_environment,
                                qb_realm_id=qb_realm_id,
                                raw_id=po_id,
                            ),
                            po_line_id,
                        )
                    )
        return keys

    @staticmethod
    def _apply_updates(instance, values: dict[str, object]) -> bool:
        changed = False
        for field_name, new_value in values.items():
            if getattr(instance, field_name) == new_value:
                continue
            setattr(instance, field_name, new_value)
            changed = True
        return changed

    @staticmethod
    def _extract_lines(raw_bill: dict[str, object]) -> list[dict[str, object]]:
        lines = raw_bill.get("Line", [])
        if not isinstance(lines, list):
            return []
        return [line for line in lines if isinstance(line, dict)]

    def _extract_purchase_order_link(self, raw_line: dict[str, object]) -> tuple[str | None, str | None]:
        linked_txns = raw_line.get("LinkedTxn", [])
        if not isinstance(linked_txns, list):
            return None, None
        for linked_txn in linked_txns:
            if not isinstance(linked_txn, dict):
                continue
            if (self._extract_str(linked_txn.get("TxnType")) or "").lower() != "purchaseorder":
                continue
            return (
                self._extract_str(linked_txn.get("TxnId")),
                self._extract_str(linked_txn.get("TxnLineId")),
            )
        return None, None

    def _extract_invoice_id(self, raw_bill: dict[str, object]) -> UUID | None:
        private_note = self._extract_str(raw_bill.get("PrivateNote"))
        if not private_note:
            return None
        match = self.INVOICE_ID_PATTERN.search(private_note)
        if not match:
            return None
        try:
            return UUID(match.group(1))
        except ValueError:
            return None

    @staticmethod
    def _extract_nested_str(value: object, child_key: str) -> str | None:
        if not isinstance(value, dict):
            return None
        child = value.get(child_key)
        if isinstance(child, dict):
            child = child.get("value")
        if child is None:
            return None
        text_value = str(child).strip()
        return text_value or None

    @staticmethod
    def _extract_nested_value(value: object, child_key: str) -> object | None:
        if not isinstance(value, dict):
            return None
        return value.get(child_key)

    @staticmethod
    def _extract_line_nested_ref(
        raw_line: dict[str, object],
        detail_key: str,
        ref_key: str,
    ) -> str | None:
        detail = raw_line.get(detail_key)
        if not isinstance(detail, dict):
            return None
        ref = detail.get(ref_key)
        if not isinstance(ref, dict):
            return None
        return QuickbooksBillSyncService._extract_str(ref.get("value"))

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text_value = str(value).strip()
        return text_value or None

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text_value = QuickbooksBillSyncService._extract_str(value)
        if text_value is None:
            raise ValueError(f"{field_name} is required in the QuickBooks payload.")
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
        except (TypeError, ValueError):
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

    def _extract_week_range(
        self,
        description: str | None,
    ) -> tuple[date | None, date | None]:
        if not description:
            return None, None
        match = self.WEEK_PATTERN.search(description)
        if match:
            return self._extract_date(match.group(1)), self._extract_date(match.group(2))

        production_match = self.PRODUCTION_WEEK_PATTERN.search(description)
        if not production_match:
            return None, None
        start_month, start_day, end_month, end_day, year = production_match.groups()
        start_year = int(year)
        if int(start_month) > int(end_month):
            start_year -= 1
        return (
            self._extract_date(f"{start_year}-{start_month}-{start_day}"),
            self._extract_date(f"{year}-{end_month}-{end_day}"),
        )

    @staticmethod
    def _dump_json(value: object) -> dict | list | None:
        if value is None:
            return None
        if isinstance(value, (dict, list)):
            return value
        return None

    @staticmethod
    def _build_scoped_qb_id(
        *,
        qb_environment: str,
        qb_realm_id: str,
        raw_id: str,
    ) -> str:
        return f"{qb_environment}|{qb_realm_id}|{raw_id}"

    @staticmethod
    def _normalize_environment(value: object) -> str:
        return "production" if value == "production" else "sandbox"

    @staticmethod
    def _format_qbo_datetime(value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return (
            value.astimezone(UTC)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

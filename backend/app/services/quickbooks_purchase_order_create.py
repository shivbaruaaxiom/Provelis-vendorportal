from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models.enums import PurchaseOrderLineStatus, PurchaseOrderStatus
from app.models.quickbooks_purchase_order import QuickbooksPurchaseOrder
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.vendor import Vendor
from app.models.worker import Worker
from app.schemas.quickbooks import (
    QuickbooksPurchaseOrderCreateStructuredRequest,
    QuickbooksPurchaseOrderLineCreateInput,
)
from app.services.quickbooks_client import QuickbooksClient


@dataclass(slots=True)
class QuickbooksPurchaseOrderCreateStructuredResult:
    realm_id: str
    created: dict[str, object]


class QuickbooksPurchaseOrderCreateService:
    def __init__(
        self,
        *,
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> None:
        self._db = db
        self._quickbooks_client = quickbooks_client

    def create_purchase_order(
        self,
        *,
        payload: QuickbooksPurchaseOrderCreateStructuredRequest,
    ) -> QuickbooksPurchaseOrderCreateStructuredResult:
        connection = self._quickbooks_client.get_active_connection()
        vendor = self._db.get(Vendor, payload.vendor_id)
        if vendor is None:
            raise ValueError(f"Vendor {payload.vendor_id} not found.")
        if not vendor.qb_vendor_id:
            raise ValueError(
                f"Vendor {payload.vendor_id} is missing a QuickBooks vendor ID."
            )

        worker_rows = self._load_workers(payload.lines)
        qbo_payload = self._build_qbo_payload(
            request_payload=payload,
            vendor=vendor,
            workers_by_id=worker_rows,
        )
        response = self._quickbooks_client.request_company_json(
            method="POST",
            realm_id=connection.realm_id,
            company_path="/purchaseorder",
            json_body=qbo_payload,
        )
        persisted = self._persist_purchase_order(
            request_payload=payload,
            response=response,
            vendor=vendor,
            workers_by_id=worker_rows,
            qb_environment=self._normalize_environment(
                getattr(connection, "environment", None)
            ),
            qb_realm_id=connection.realm_id,
        )
        self._db.commit()

        return QuickbooksPurchaseOrderCreateStructuredResult(
            realm_id=connection.realm_id,
            created={
                "qb_po_id": persisted.qb_po_id,
                "qb_po_line_ids": [line.qb_po_line_id for line in persisted.lines],
                "data": response,
            },
        )

    def _load_workers(
        self,
        lines: list[QuickbooksPurchaseOrderLineCreateInput],
    ) -> dict[str, Worker]:
        workers_by_id: dict[str, Worker] = {}
        for line in lines:
            worker = self._db.get(Worker, line.worker_id)
            if worker is None:
                raise ValueError(f"Worker {line.worker_id} not found.")
            if not worker.qb_item_id:
                raise ValueError(
                    f"Worker {line.worker_id} is missing a QuickBooks item ID."
                )
            workers_by_id[str(line.worker_id)] = worker
        return workers_by_id

    def _build_qbo_payload(
        self,
        *,
        request_payload: QuickbooksPurchaseOrderCreateStructuredRequest,
        vendor: Vendor,
        workers_by_id: dict[str, Worker],
    ) -> dict[str, object]:
        payload: dict[str, object] = {
            "VendorRef": {"value": vendor.qb_vendor_id},
            "Line": [
                self._build_qbo_line(line=line, worker=workers_by_id[str(line.worker_id)])
                for line in request_payload.lines
            ],
        }
        if request_payload.po_number:
            payload["DocNumber"] = request_payload.po_number.strip()
        if request_payload.txn_date:
            payload["TxnDate"] = request_payload.txn_date.isoformat()
        if request_payload.expected_date:
            payload["ExpectedDate"] = request_payload.expected_date.isoformat()
        if request_payload.private_note:
            payload["PrivateNote"] = request_payload.private_note.strip()
        if request_payload.currency_code:
            payload["CurrencyRef"] = {"value": request_payload.currency_code}
        return payload

    def _build_qbo_line(
        self,
        *,
        line: QuickbooksPurchaseOrderLineCreateInput,
        worker: Worker,
    ) -> dict[str, object]:
        description = line.description or self._build_default_line_description(line=line, worker=worker)
        amount = line.expected_amount or (line.hours_authorized * line.pay_rate)
        detail: dict[str, object] = {
            "ItemRef": {"value": worker.qb_item_id},
            "Qty": self._decimal_to_float(line.hours_authorized),
            "UnitPrice": self._decimal_to_float(line.pay_rate),
        }
        if line.tax_code_ref:
            detail["TaxCodeRef"] = {"value": line.tax_code_ref}
        if line.customer_ref:
            detail["CustomerRef"] = {"value": line.customer_ref}
        if line.class_ref:
            detail["ClassRef"] = {"value": line.class_ref}

        return {
            "DetailType": "ItemBasedExpenseLineDetail",
            "Amount": self._decimal_to_float(amount),
            "Description": description,
            "ItemBasedExpenseLineDetail": detail,
        }

    def _persist_purchase_order(
        self,
        *,
        request_payload: QuickbooksPurchaseOrderCreateStructuredRequest,
        response: dict[str, object],
        vendor: Vendor,
        workers_by_id: dict[str, Worker],
        qb_environment: str,
        qb_realm_id: str,
    ) -> QuickbooksPurchaseOrder:
        po_payload = response.get("PurchaseOrder", {})
        if not isinstance(po_payload, dict):
            raise ValueError("QuickBooks returned an unexpected purchase order payload.")

        raw_qb_po_id = self._extract_str(po_payload.get("Id"))
        if raw_qb_po_id is None:
            raise ValueError("QuickBooks PurchaseOrder response is missing Id.")
        qb_po_id = self._build_scoped_qb_id(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            raw_id=raw_qb_po_id,
        )

        purchase_order = QuickbooksPurchaseOrder(
            qb_po_id=qb_po_id,
            vendor_id=vendor.vendor_id,
            po_number=self._extract_str(po_payload.get("DocNumber")) or raw_qb_po_id,
            currency_code=self._extract_nested_value(po_payload.get("CurrencyRef")) or "USD",
            status=PurchaseOrderStatus.OPEN,
            qb_doc_number=self._extract_str(po_payload.get("DocNumber")),
            qb_object_id=raw_qb_po_id,
            qb_txn_date=request_payload.txn_date,
            qb_sync_token=self._extract_str(po_payload.get("SyncToken")),
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_total_amount=self._extract_decimal(po_payload.get("TotalAmt")),
            qb_po_status=self._extract_str(po_payload.get("POStatus")) or "OPEN",
            qb_expected_date=request_payload.expected_date,
            qb_private_note=request_payload.private_note,
            qb_vendor_ref=vendor.qb_vendor_id,
            qb_vendor_addr_json=self._dump_json(po_payload.get("VendorAddr")),
            qb_ship_addr_json=self._dump_json(po_payload.get("ShipAddr")),
            qb_created_at=self._extract_metadata_datetime(po_payload, "CreateTime"),
            qb_last_updated_at=self._extract_metadata_datetime(po_payload, "LastUpdatedTime"),
            synced_at=datetime.now().astimezone(),
        )
        self._db.add(purchase_order)
        self._db.flush()

        raw_lines = po_payload.get("Line", [])
        if not isinstance(raw_lines, list):
            raw_lines = []

        persisted_lines: list[QuickbooksPurchaseOrderLine] = []
        for index, request_line in enumerate(request_payload.lines):
            raw_line = raw_lines[index] if index < len(raw_lines) and isinstance(raw_lines[index], dict) else {}
            worker = workers_by_id[str(request_line.worker_id)]
            line_id = self._extract_str(raw_line.get("Id")) or str(index + 1)
            line_num = self._extract_int(raw_line.get("LineNum")) or index + 1
            amount = request_line.expected_amount or (request_line.hours_authorized * request_line.pay_rate)
            po_line = QuickbooksPurchaseOrderLine(
                qb_po_line_id=f"{qb_po_id}:{line_id}",
                qb_po_id=qb_po_id,
                vendor_id=vendor.vendor_id,
                assignment_id=None,
                worker_id=worker.worker_id,
                client_id=None,
                external_worker_id=worker.external_worker_id,
                work_order_id=request_line.work_order_id,
                candidate_name_snapshot=worker.display_name,
                week_start=request_line.week_start,
                week_end=request_line.week_end,
                hours_authorized=request_line.hours_authorized,
                pay_rate=request_line.pay_rate,
                expected_amount=amount,
                billed_amount=Decimal("0.00"),
                remaining_amount=amount,
                line_status=PurchaseOrderLineStatus.OPEN,
                qb_customer_ref=request_line.customer_ref,
                qb_class_ref=request_line.class_ref,
                qb_line_num=line_num,
                qb_line_object_id=line_id,
                qb_line_amount=self._extract_decimal(raw_line.get("Amount")) or amount,
                qb_description=self._extract_str(raw_line.get("Description"))
                or self._build_default_line_description(line=request_line, worker=worker),
                qb_detail_type=self._extract_str(raw_line.get("DetailType"))
                or "ItemBasedExpenseLineDetail",
                qb_item_ref=worker.qb_item_id,
                qb_tax_code_ref=request_line.tax_code_ref,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                synced_at=datetime.now().astimezone(),
            )
            self._db.add(po_line)
            persisted_lines.append(po_line)

        purchase_order.lines = persisted_lines
        return purchase_order

    def _build_default_line_description(
        self,
        *,
        line: QuickbooksPurchaseOrderLineCreateInput,
        worker: Worker,
    ) -> str:
        parts = [worker.display_name]
        if worker.external_worker_id:
            parts.append(f"WORKER ID: {worker.external_worker_id}")
        if line.week_start and line.week_end:
            parts.append(f"WEEK: {line.week_start.isoformat()} to {line.week_end.isoformat()}")
        return " | ".join(parts)

    @staticmethod
    def _extract_nested_value(value: object) -> str | None:
        if not isinstance(value, dict):
            return None
        nested = value.get("value")
        if nested is None:
            return None
        text = str(nested).strip()
        return text or None

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _extract_decimal(value: object) -> Decimal | None:
        if value is None or value == "":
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
    def _extract_metadata_datetime(payload: dict[str, object], field_name: str) -> datetime | None:
        metadata = payload.get("MetaData")
        if not isinstance(metadata, dict):
            return None
        raw = metadata.get(field_name)
        if not isinstance(raw, str):
            return None
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            return None

    @staticmethod
    def _dump_json(value: object) -> str | None:
        if value is None:
            return None
        try:
            return json.dumps(value)
        except TypeError:
            return None

    @staticmethod
    def _decimal_to_float(value: Decimal) -> float:
        return float(value)

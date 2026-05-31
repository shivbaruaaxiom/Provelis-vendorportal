from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.vendor import Vendor
from app.models.worker import Worker
from app.schemas.quickbooks import QuickbooksWorkerCreateInput
from app.services.quickbooks_client import QuickbooksClient


@dataclass(slots=True)
class QuickbooksWorkerCreateResult:
    realm_id: str
    created: list[dict[str, object]]


class QuickbooksWorkerCreateService:
    def __init__(
        self,
        *,
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> None:
        self._db = db
        self._quickbooks_client = quickbooks_client

    def create_workers(
        self,
        *,
        workers: list[QuickbooksWorkerCreateInput],
    ) -> QuickbooksWorkerCreateResult:
        connection = self._quickbooks_client.get_active_connection()
        created: list[dict[str, object]] = []

        for worker_input in workers:
            vendor = self._db.get(Vendor, worker_input.vendor_id)
            if vendor is None:
                raise ValueError(f"Vendor {worker_input.vendor_id} not found.")
            if not vendor.qb_vendor_id:
                raise ValueError(
                    f"Vendor {worker_input.vendor_id} is missing a QuickBooks vendor ID."
                )

            payload = self._build_item_payload(worker_input=worker_input, vendor=vendor)
            response = self._quickbooks_client.request_company_json(
                method="POST",
                realm_id=connection.realm_id,
                company_path="/item",
                json_body=payload,
            )
            persisted_worker = self._upsert_worker(
                vendor=vendor,
                worker_input=worker_input,
                response=response,
            )
            self._db.flush()
            created.append(
                {
                    "worker_id": persisted_worker.worker_id,
                    "vendor_id": vendor.vendor_id,
                    "qb_item_id": persisted_worker.qb_item_id,
                    "qb_item_name": persisted_worker.qb_item_name,
                    "external_worker_id": persisted_worker.external_worker_id,
                    "data": response,
                }
            )

        self._db.commit()
        return QuickbooksWorkerCreateResult(
            realm_id=connection.realm_id,
            created=created,
        )

    def _build_item_payload(
        self,
        *,
        worker_input: QuickbooksWorkerCreateInput,
        vendor: Vendor,
    ) -> dict[str, object]:
        item_name = (worker_input.item_name or worker_input.display_name).strip()

        payload: dict[str, object] = {
            "Name": item_name,
            "Type": "Service",
            "IncomeAccountRef": {"value": worker_input.income_account_ref},
        }

        if worker_input.default_bill_rate is not None:
            payload["UnitPrice"] = self._decimal_to_float(worker_input.default_bill_rate)
        if worker_input.expense_account_ref:
            payload["ExpenseAccountRef"] = {"value": worker_input.expense_account_ref}
        if worker_input.default_pay_rate is not None:
            payload["PurchaseCost"] = self._decimal_to_float(worker_input.default_pay_rate)
        sales_description = (
            self._clean_optional(worker_input.sales_description)
            or self._build_sales_description(worker_input)
        )
        if sales_description:
            payload["Description"] = sales_description

        return payload

    def _upsert_worker(
        self,
        *,
        vendor: Vendor,
        worker_input: QuickbooksWorkerCreateInput,
        response: dict[str, object],
    ) -> Worker:
        item_payload = response.get("Item", {})
        if not isinstance(item_payload, dict):
            item_payload = {}

        qb_item_id = self._clean_optional(item_payload.get("Id"))
        if qb_item_id:
            worker = (
                self._db.query(Worker)
                .filter(Worker.qb_item_id == qb_item_id)
                .first()
            )
        else:
            worker = None

        if worker is None and worker_input.external_worker_id:
            worker = (
                self._db.query(Worker)
                .filter(Worker.external_worker_id == worker_input.external_worker_id)
                .first()
            )

        if worker is None:
            worker = Worker(
                vendor_id=vendor.vendor_id,
                display_name=worker_input.display_name.strip(),
            )
            self._db.add(worker)

        worker.vendor_id = vendor.vendor_id
        worker.external_worker_id = self._clean_optional(worker_input.external_worker_id)
        worker.first_name = self._clean_optional(worker_input.first_name)
        worker.last_name = self._clean_optional(worker_input.last_name)
        worker.display_name = worker_input.display_name.strip()
        worker.default_pay_rate = worker_input.default_pay_rate
        worker.default_bill_rate = worker_input.default_bill_rate
        worker.qb_item_id = qb_item_id
        worker.qb_item_name = self._clean_optional(item_payload.get("Name"))
        worker.qb_parent_item_name = self._clean_optional(
            item_payload.get("FullyQualifiedName")
        )
        worker.qb_expense_account_ref = self._extract_nested_value(
            item_payload, "ExpenseAccountRef"
        )
        worker.qb_income_account_ref = self._extract_nested_value(
            item_payload, "IncomeAccountRef"
        )
        worker.qb_tax_code_ref = self._extract_nested_value(item_payload, "TaxCodeRef")
        worker.qb_sync_token = self._clean_optional(item_payload.get("SyncToken"))
        worker.notes = self._build_worker_notes(worker_input=worker_input, vendor=vendor)

        return worker

    def _build_sales_description(self, worker_input: QuickbooksWorkerCreateInput) -> str:
        parts = [worker_input.display_name.strip()]
        if worker_input.external_worker_id:
            parts.append(f"WORKER ID: {worker_input.external_worker_id.strip()}")
        if worker_input.work_order_id:
            parts.append(f"WORK ORDER: {worker_input.work_order_id.strip()}")
        return " | ".join(parts)

    def _build_worker_notes(
        self,
        *,
        worker_input: QuickbooksWorkerCreateInput,
        vendor: Vendor,
    ) -> str | None:
        parts: list[str] = []
        parts.append(f"VENDOR: {vendor.vendor_name}")
        if worker_input.external_worker_id:
            parts.append(f"WORKER ID: {worker_input.external_worker_id.strip()}")
        if worker_input.work_order_id:
            parts.append(f"WORK ORDER: {worker_input.work_order_id.strip()}")
        if not parts:
            return None
        return " | ".join(parts)

    @staticmethod
    def _extract_nested_value(payload: dict[str, object], key: str) -> str | None:
        raw = payload.get(key)
        if not isinstance(raw, dict):
            return None
        return QuickbooksWorkerCreateService._clean_optional(raw.get("value"))

    @staticmethod
    def _clean_optional(value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @staticmethod
    def _decimal_to_float(value: Decimal) -> float:
        return float(value)

from __future__ import annotations

import logging
import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.worker import Worker
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_sync import (
    QuickbooksSyncCounts,
    QuickbooksSyncResult,
    QuickbooksSyncRunner,
)
from app.models.enums import QuickbooksSyncTriggerSource

logger = logging.getLogger(__name__)


class QuickbooksWorkerSyncService:
    ENTITY_NAME = "Item"
    PAGE_SIZE = 100
    INCREMENTAL_OVERLAP = timedelta(minutes=10)
    WORKER_ID_PATTERN = re.compile(r"WORKER ID:\s*([^|]+)")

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

    def sync_workers(
        self,
        *,
        trigger_source: QuickbooksSyncTriggerSource = QuickbooksSyncTriggerSource.MANUAL,
        full_sync: bool = False,
    ) -> QuickbooksSyncResult:
        return self._sync_runner.run(
            entity_name=self.ENTITY_NAME,
            trigger_source=trigger_source,
            operation=lambda: self._sync_workers(full_sync=full_sync),
        )

    def _sync_workers(self, *, full_sync: bool = False) -> QuickbooksSyncCounts:
        counts = QuickbooksSyncCounts()
        connection = self._quickbooks_client.get_active_connection()
        qb_environment = self._normalize_environment(getattr(connection, "environment", None))
        qb_realm_id = self._required_str(
            getattr(connection, "realm_id", None),
            "QuickBooks connection realm_id",
        )
        updated_since = None if full_sync else self._get_incremental_sync_start(
            qb_realm_id=qb_realm_id,
        )

        raw_items = self._fetch_all_items(
            connection=connection,
            updated_since=updated_since,
        )
        if not raw_items:
            return counts

        # Pre-collect referenced IDs in one pass so the vendor and worker
        # lookups can be scoped instead of pulling the whole table per realm.
        preferred_vendor_ids: set[str] = set()
        qb_item_ids: set[str] = set()
        external_worker_ids: set[str] = set()
        for raw_item in raw_items:
            preferred_vendor_id = self._extract_nested_str(
                raw_item, "PreferredVendorRef", "value"
            )
            if preferred_vendor_id:
                preferred_vendor_ids.add(preferred_vendor_id)
            qb_item_id = self._extract_str(raw_item.get("Id"))
            if qb_item_id:
                qb_item_ids.add(qb_item_id)
            external_worker_id = self._extract_worker_id(
                self._extract_str(raw_item.get("Description"))
            )
            if external_worker_id:
                external_worker_ids.add(external_worker_id)

        vendor_lookup: dict[str, Vendor] = {}
        if preferred_vendor_ids:
            vendor_lookup = {
                vendor.qb_vendor_id: vendor
                for vendor in self._db.query(Vendor)
                .filter(
                    Vendor.qb_vendor_id.isnot(None),
                    Vendor.qb_environment == qb_environment,
                    Vendor.qb_realm_id == qb_realm_id,
                    Vendor.qb_vendor_id.in_(preferred_vendor_ids),
                )
                .all()
            }

        # Single scoped query covers both lookup paths the per-item resolver
        # used to make 2 queries each for — kills the N+1.
        worker_by_qb_item_id: dict[str, Worker] = {}
        worker_by_external_id: dict[str, Worker] = {}
        worker_match_clauses = []
        if qb_item_ids:
            worker_match_clauses.append(Worker.qb_item_id.in_(qb_item_ids))
        if external_worker_ids:
            worker_match_clauses.append(
                Worker.external_worker_id.in_(external_worker_ids)
            )
        if worker_match_clauses:
            for worker in (
                self._db.query(Worker)
                .filter(
                    Worker.qb_environment == qb_environment,
                    Worker.qb_realm_id == qb_realm_id,
                    sa.or_(*worker_match_clauses),
                )
                .all()
            ):
                if worker.qb_item_id:
                    worker_by_qb_item_id[worker.qb_item_id] = worker
                if worker.external_worker_id:
                    worker_by_external_id[worker.external_worker_id] = worker

        for raw_item in raw_items:
            normalized = self._normalize_item(
                raw_item,
                vendor_lookup=vendor_lookup,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            if normalized is None:
                continue
            counts.fetched += 1
            existing, inserted_new = self._resolve_existing_worker(
                normalized=normalized,
                worker_by_qb_item_id=worker_by_qb_item_id,
                worker_by_external_id=worker_by_external_id,
            )

            if inserted_new:
                counts.inserted += 1
                continue
            if existing is None:
                new_worker = Worker(**normalized)
                self._db.add(new_worker)
                if new_worker.qb_item_id:
                    worker_by_qb_item_id[new_worker.qb_item_id] = new_worker
                if new_worker.external_worker_id:
                    worker_by_external_id[new_worker.external_worker_id] = new_worker
                counts.inserted += 1
                continue

            if self._apply_updates(existing, normalized):
                counts.updated += 1

        return counts

    def _fetch_all_items(
        self,
        *,
        connection,
        updated_since: datetime | None = None,
    ) -> list[dict[str, object]]:
        start_position = 1
        items: list[dict[str, object]] = []
        updated_since_clause = ""
        if updated_since is not None:
            updated_since_clause = (
                "AND MetaData.LastUpdatedTime >= "
                f"'{self._format_qbo_datetime(updated_since)}' "
            )

        while True:
            payload = self._quickbooks_client.request_company_json(
                method="GET",
                realm_id=connection.realm_id,
                company_path="/query",
                query={
                    "query": (
                        "SELECT * FROM Item "
                        "WHERE Type = 'Service' "
                        "AND Active = true "
                        f"{updated_since_clause}"
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("Item", [])
            if not isinstance(batch, list):
                batch = []

            items.extend(item for item in batch if isinstance(item, dict))
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return items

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

    def _normalize_item(
        self,
        raw_item: dict[str, object],
        *,
        vendor_lookup: dict[str, Vendor],
        qb_environment: str,
        qb_realm_id: str,
    ) -> dict[str, object] | None:
        description = self._extract_str(raw_item.get("Description"))
        external_worker_id = self._extract_worker_id(description)
        display_name = self._derive_display_name(raw_item)
        default_bill_rate = self._extract_decimal(raw_item.get("UnitPrice"))
        default_pay_rate = self._extract_decimal(raw_item.get("PurchaseCost"))
        preferred_vendor_id = self._extract_nested_str(
            raw_item, "PreferredVendorRef", "value"
        )
        vendor = vendor_lookup.get(preferred_vendor_id) if preferred_vendor_id else None

        return {
            "vendor_id": vendor.vendor_id if vendor is not None else None,
            "external_worker_id": external_worker_id,
            "display_name": display_name,
            "first_name": self._derive_first_name(display_name),
            "last_name": self._derive_last_name(display_name),
            "default_pay_rate": default_pay_rate,
            "default_bill_rate": default_bill_rate,
            "qb_item_id": self._extract_str(raw_item.get("Id")),
            "qb_realm_id": qb_realm_id,
            "qb_item_name": self._extract_str(raw_item.get("Name")),
            "qb_fully_qualified_name": self._extract_str(raw_item.get("FullyQualifiedName")),
            "qb_sub_item": self._extract_bool(raw_item.get("SubItem")),
            "qb_parent_item_ref": self._extract_nested_str(raw_item, "ParentRef", "value"),
            "qb_parent_item_name": self._extract_nested_str(raw_item, "ParentRef", "name"),
            "qb_level": self._extract_int(raw_item.get("Level")),
            "qb_expense_account_ref": self._extract_nested_str(
                raw_item, "ExpenseAccountRef", "value"
            ),
            "qb_income_account_ref": self._extract_nested_str(
                raw_item, "IncomeAccountRef", "value"
            ),
            "qb_tax_code_ref": (
                self._extract_nested_str(raw_item, "TaxCodeRef", "value")
                or self._extract_nested_str(raw_item, "SalesTaxCodeRef", "value")
            ),
            "qb_sales_tax_code_ref": self._extract_nested_str(
                raw_item, "SalesTaxCodeRef", "value"
            ),
            "qb_sales_tax_included": self._extract_bool(raw_item.get("SalesTaxIncluded")),
            "qb_purchase_tax_included": self._extract_bool(
                raw_item.get("PurchaseTaxIncluded")
            ),
            "qb_sync_token": self._extract_str(raw_item.get("SyncToken")),
            "qb_environment": qb_environment,
            "qb_active": raw_item.get("Active") if isinstance(raw_item.get("Active"), bool) else True,
            "qb_created_at": self._extract_metadata_datetime(raw_item, "CreateTime"),
            "qb_last_updated_at": self._extract_metadata_datetime(raw_item, "LastUpdatedTime"),
            "notes": description,
        }

    def _resolve_existing_worker(
        self,
        *,
        normalized: dict[str, object],
        worker_by_qb_item_id: dict[str, Worker] | None = None,
        worker_by_external_id: dict[str, Worker] | None = None,
    ) -> tuple[Worker | None, bool]:
        qb_item_id = normalized["qb_item_id"]
        external_worker_id = normalized["external_worker_id"]
        qb_match: Worker | None = None
        external_match: Worker | None = None

        # Resolve from pre-built lookups when provided; fall back to per-item
        # queries to keep backwards-compatibility with any direct callers/tests.
        if qb_item_id:
            if worker_by_qb_item_id is not None:
                qb_match = worker_by_qb_item_id.get(qb_item_id)
            else:
                qb_match = (
                    self._db.query(Worker)
                    .filter(
                        Worker.qb_item_id == qb_item_id,
                        Worker.qb_environment == normalized["qb_environment"],
                        Worker.qb_realm_id == normalized["qb_realm_id"],
                    )
                    .first()
                )

        if external_worker_id:
            if worker_by_external_id is not None:
                external_match = worker_by_external_id.get(external_worker_id)
            else:
                external_match = (
                    self._db.query(Worker)
                    .filter(
                        Worker.external_worker_id == external_worker_id,
                        Worker.qb_environment == normalized["qb_environment"],
                        Worker.qb_realm_id == normalized["qb_realm_id"],
                    )
                    .first()
                )

        if qb_match is not None and external_match is not None and qb_match is not external_match:
            if self._should_preserve_existing_worker(existing=external_match, normalized=normalized):
                self._detach_existing_worker_identity(external_match)
                self._evict_worker_from_lookups(
                    external_match, worker_by_qb_item_id, worker_by_external_id
                )
                self._db.flush()
            else:
                self._detach_existing_worker_identity(qb_match)
                self._evict_worker_from_lookups(
                    qb_match, worker_by_qb_item_id, worker_by_external_id
                )
                self._db.flush()
                return external_match, False

        if qb_match is not None:
            return qb_match, False

        if external_match is None:
            return None, False

        if self._should_preserve_existing_worker(existing=external_match, normalized=normalized):
            self._detach_existing_worker_identity(external_match)
            self._evict_worker_from_lookups(
                external_match, worker_by_qb_item_id, worker_by_external_id
            )
            self._db.flush()
            new_worker = Worker(**normalized)
            self._db.add(new_worker)
            if worker_by_qb_item_id is not None and new_worker.qb_item_id:
                worker_by_qb_item_id[new_worker.qb_item_id] = new_worker
            if worker_by_external_id is not None and new_worker.external_worker_id:
                worker_by_external_id[new_worker.external_worker_id] = new_worker
            return None, True

        return external_match, False

    @staticmethod
    def _evict_worker_from_lookups(
        worker: Worker,
        worker_by_qb_item_id: dict[str, Worker] | None,
        worker_by_external_id: dict[str, Worker] | None,
    ) -> None:
        # A detach clears the worker's qb/external identity; remove any dict
        # entries that still point at this row so later items don't false-match.
        for lookup in (worker_by_qb_item_id, worker_by_external_id):
            if lookup is None:
                continue
            stale_keys = [k for k, v in lookup.items() if v is worker]
            for key in stale_keys:
                del lookup[key]

    def _apply_updates(self, worker: Worker, normalized: dict[str, object]) -> bool:
        changed = False
        for field_name, new_value in normalized.items():
            if field_name == "external_worker_id" and getattr(worker, field_name):
                continue
            if (
                field_name == "vendor_id"
                and new_value is None
                and getattr(worker, field_name) is not None
            ):
                continue
            if getattr(worker, field_name) == new_value:
                continue
            setattr(worker, field_name, new_value)
            changed = True
        return changed

    def _derive_display_name(self, raw_item: dict[str, object]) -> str:
        name = self._extract_str(raw_item.get("Name")) or "Unnamed QuickBooks Item"
        if " - " in name:
            return name.split(" - ", 1)[0].strip()
        return name

    @staticmethod
    def _derive_first_name(display_name: str) -> str | None:
        parsed = QuickbooksWorkerSyncService._split_display_name(display_name)
        if parsed is None:
            return None
        return parsed[1]

    @staticmethod
    def _derive_last_name(display_name: str) -> str | None:
        parsed = QuickbooksWorkerSyncService._split_display_name(display_name)
        if parsed is None:
            return None
        return parsed[0]

    @staticmethod
    def _split_display_name(display_name: str | None) -> tuple[str, str] | None:
        if not display_name:
            return None
        if "," not in display_name:
            return None
        last_name, first_name = display_name.split(",", 1)
        cleaned_last = last_name.strip()
        cleaned_first = first_name.strip()
        if not cleaned_last or not cleaned_first:
            return None
        return cleaned_last, cleaned_first

    def _should_preserve_existing_worker(
        self,
        *,
        existing: Worker,
        normalized: dict[str, object],
    ) -> bool:
        normalized_display_name = self._extract_str(normalized.get("display_name"))
        existing_display_name = self._extract_str(getattr(existing, "display_name", None))
        existing_qb_item_id = self._extract_str(getattr(existing, "qb_item_id", None))
        normalized_qb_item_id = self._extract_str(normalized.get("qb_item_id"))

        if existing_qb_item_id and existing_qb_item_id == normalized_qb_item_id:
            return False

        if existing_display_name == normalized_display_name:
            return False

        return self._worker_has_history(existing)

    def _detach_existing_worker_identity(self, worker: Worker) -> None:
        logger.warning(
            "Detaching stale worker identity during QuickBooks sync: worker_id=%s external_worker_id=%s qb_item_id=%s display_name=%s",
            getattr(worker, "worker_id", None),
            getattr(worker, "external_worker_id", None),
            getattr(worker, "qb_item_id", None),
            getattr(worker, "display_name", None),
        )
        worker.external_worker_id = None
        worker.qb_item_id = None
        worker.qb_realm_id = None
        worker.qb_item_name = None
        worker.qb_fully_qualified_name = None
        worker.qb_sub_item = None
        worker.qb_parent_item_ref = None
        worker.qb_parent_item_name = None
        worker.qb_level = None
        worker.qb_sync_token = None
        worker.qb_expense_account_ref = None
        worker.qb_income_account_ref = None
        worker.qb_tax_code_ref = None
        worker.qb_sales_tax_code_ref = None
        worker.qb_sales_tax_included = None
        worker.qb_purchase_tax_included = None
        worker.qb_environment = None
        worker.qb_active = False
        worker.qb_created_at = None
        worker.qb_last_updated_at = None

    @staticmethod
    def _worker_has_history(worker: Worker) -> bool:
        invoice_lines = getattr(worker, "invoice_lines", None)
        if invoice_lines:
            return True
        po_lines = getattr(worker, "po_lines", None)
        if po_lines:
            return True
        return False

    def _extract_worker_id(self, description: str | None) -> str | None:
        if not description:
            return None
        match = self.WORKER_ID_PATTERN.search(description)
        if not match:
            return None
        return match.group(1).strip() or None

    @staticmethod
    def _extract_nested_str(
        payload: dict[str, object],
        parent_key: str,
        child_key: str,
    ) -> str | None:
        parent = payload.get(parent_key)
        if not isinstance(parent, dict):
            return None
        return QuickbooksWorkerSyncService._extract_str(parent.get(child_key))

    @staticmethod
    def _extract_metadata_datetime(
        payload: dict[str, object],
        field_name: str,
    ) -> datetime | None:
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
    def _extract_decimal(value: object) -> Decimal | None:
        if value is None or value == "":
            return None
        try:
            return Decimal(str(value))
        except (InvalidOperation, ValueError):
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
    def _extract_bool(value: object) -> bool | None:
        return value if isinstance(value, bool) else None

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

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text = QuickbooksWorkerSyncService._extract_str(value)
        if text is None:
            raise ValueError(f"{field_name} is required.")
        return text

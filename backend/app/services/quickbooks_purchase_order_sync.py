from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.enums import (
    PurchaseOrderLineStatus,
    PurchaseOrderStatus,
    QuickbooksSyncTriggerSource,
)
from app.models.quickbooks_purchase_order import QuickbooksPurchaseOrder
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.worker import Worker
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_sync import (
    QuickbooksSyncCounts,
    QuickbooksSyncResult,
    QuickbooksSyncRunner,
)


@dataclass(slots=True)
class _PurchaseOrderBatchRefs:
    qb_vendor_ids: set[str] = field(default_factory=set)
    qb_object_ids: set[str] = field(default_factory=set)
    po_numbers: set[str] = field(default_factory=set)
    qb_line_object_ids: set[str] = field(default_factory=set)
    qb_line_nums: set[int] = field(default_factory=set)
    qb_item_ids: set[str] = field(default_factory=set)
    external_worker_ids: set[str] = field(default_factory=set)
    scoped_qb_po_ids: set[str] = field(default_factory=set)


class QuickbooksPurchaseOrderSyncService:
    ENTITY_NAME = "PurchaseOrder"
    PAGE_SIZE = 100
    INCREMENTAL_OVERLAP = timedelta(minutes=10)
    WORKER_ID_PATTERN = re.compile(r"WORKER ID:\s*([^|]+)")
    WEEK_PATTERN = re.compile(
        r"WEEK:\s*(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})"
    )
    PRODUCTION_WEEK_PATTERN = re.compile(
        r"(?<!\d)(\d{2})/(\d{2})-(\d{2})/(\d{2})/(\d{4})(?!\d)"
    )
    PRODUCTION_WEEK_END_PATTERN = re.compile(
        r"(?<!\d)(\d{1,2})/(\d{1,2})/(\d{4})(?!\d)"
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

    def sync_purchase_orders(
        self,
        *,
        trigger_source: QuickbooksSyncTriggerSource = QuickbooksSyncTriggerSource.MANUAL,
        full_sync: bool = False,
    ) -> QuickbooksSyncResult:
        return self._sync_runner.run(
            entity_name=self.ENTITY_NAME,
            trigger_source=trigger_source,
            operation=lambda: self._sync_purchase_orders(full_sync=full_sync),
        )

    def _sync_purchase_orders(self, *, full_sync: bool = False) -> QuickbooksSyncCounts:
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
        raw_purchase_orders = self._fetch_all_purchase_orders(
            connection=connection,
            updated_since=updated_since,
        )
        counts.fetched = len(raw_purchase_orders)
        if not raw_purchase_orders:
            return counts

        batch_refs = self._collect_batch_refs(
            raw_purchase_orders,
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
        )
        vendor_lookup = self._build_vendor_lookup(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_vendor_ids=batch_refs.qb_vendor_ids,
        )
        worker_by_qb_item_id, worker_by_external_id = self._build_worker_lookups(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_item_ids=batch_refs.qb_item_ids,
            external_worker_ids=batch_refs.external_worker_ids,
        )
        existing_po_by_qb_id, existing_po_by_number = self._build_purchase_order_lookups(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            qb_object_ids=batch_refs.qb_object_ids,
            po_numbers=batch_refs.po_numbers,
        )
        candidate_qb_po_ids = set(batch_refs.scoped_qb_po_ids)
        candidate_qb_po_ids.update(
            purchase_order.qb_po_id
            for purchase_order in existing_po_by_qb_id.values()
            if purchase_order.qb_po_id
        )
        candidate_qb_po_ids.update(
            purchase_order.qb_po_id
            for purchase_order in existing_po_by_number.values()
            if purchase_order.qb_po_id
        )
        existing_line_by_qb_line_id, existing_line_by_po_and_num = (
            self._build_purchase_order_line_lookups(
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                qb_po_ids=candidate_qb_po_ids,
                qb_line_object_ids=batch_refs.qb_line_object_ids,
                qb_line_nums=batch_refs.qb_line_nums,
            )
        )

        purchase_order_rows: list[dict[str, object]] = []
        purchase_order_line_rows: list[dict[str, object]] = []
        worker_vendor_backfills: dict[object, object] = {}
        worker_vendor_state = {
            worker.worker_id: worker.vendor_id
            for worker in worker_by_qb_item_id.values()
            if getattr(worker, "worker_id", None) is not None
        }
        worker_vendor_state.update(
            {
                worker.worker_id: worker.vendor_id
                for worker in worker_by_external_id.values()
                if getattr(worker, "worker_id", None) is not None
            }
        )

        for raw_po in raw_purchase_orders:
            vendor = self._resolve_vendor(raw_po, vendor_lookup)
            normalized_po = self._normalize_purchase_order(
                raw_po,
                vendor.vendor_id,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            raw_qb_po_id = normalized_po["qb_object_id"]

            existing_po = existing_po_by_qb_id.get(normalized_po["qb_object_id"])
            if existing_po is None and normalized_po["po_number"]:
                existing_po = existing_po_by_number.get(normalized_po["po_number"])
            if existing_po is not None:
                normalized_po["qb_po_id"] = existing_po.qb_po_id

            purchase_order_rows.append(normalized_po)
            header_changed = existing_po is not None and self._has_changes(
                existing_po,
                normalized_po,
                volatile_fields={"synced_at"},
            )
            po_inserted = existing_po is None
            if existing_po is None:
                counts.inserted += 1

            line_inserted = False
            line_updated = False
            worker_vendor_backfilled = False
            for raw_line in self._extract_lines(raw_po):
                normalized_line = self._normalize_purchase_order_line(
                    raw_po=raw_po,
                    raw_line=raw_line,
                    vendor_id=vendor.vendor_id,
                    qb_environment=qb_environment,
                    qb_realm_id=qb_realm_id,
                    worker_by_qb_item_id=worker_by_qb_item_id,
                    worker_by_external_id=worker_by_external_id,
                )
                existing_line = existing_line_by_qb_line_id.get(
                    normalized_line["qb_po_line_id"]
                )

                if existing_line is None and existing_po is not None:
                    qb_line_num = normalized_line["qb_line_num"]
                    if qb_line_num is not None:
                        existing_line = existing_line_by_po_and_num.get(
                            (existing_po.qb_po_id, qb_line_num)
                        )

                if existing_line is not None and existing_po is not None:
                    normalized_line["qb_po_id"] = existing_po.qb_po_id
                    normalized_line["qb_po_line_id"] = existing_line.qb_po_line_id
                elif existing_po is not None and existing_po.qb_po_id != raw_qb_po_id:
                    normalized_line["qb_po_id"] = existing_po.qb_po_id
                    normalized_line["qb_po_line_id"] = (
                        f"{existing_po.qb_po_id}:{normalized_line['qb_line_object_id']}"
                    )

                worker_id = normalized_line.get("worker_id")
                if (
                    worker_id is not None
                    and worker_vendor_state.get(worker_id) is None
                    and worker_id not in worker_vendor_backfills
                ):
                    worker_vendor_backfills[worker_id] = vendor.vendor_id
                    worker_vendor_state[worker_id] = vendor.vendor_id
                    worker_vendor_backfilled = True

                purchase_order_line_rows.append(normalized_line)
                if existing_line is None:
                    line_inserted = True
                else:
                    if self._has_changes(
                        existing_line,
                        normalized_line,
                        volatile_fields={"synced_at"},
                    ):
                        line_updated = True

            if not po_inserted and existing_po is not None and (
                header_changed
                or line_inserted
                or line_updated
                or worker_vendor_backfilled
            ):
                counts.updated += 1

        self._persist_purchase_order_rows(
            purchase_order_rows,
            existing_po_by_qb_id=existing_po_by_qb_id,
            existing_po_by_number=existing_po_by_number,
        )
        self._persist_purchase_order_line_rows(
            purchase_order_line_rows,
            existing_line_by_qb_line_id=existing_line_by_qb_line_id,
            existing_line_by_po_and_num=existing_line_by_po_and_num,
        )
        self._backfill_worker_vendors(worker_vendor_backfills)

        return counts

    def _collect_batch_refs(
        self,
        raw_purchase_orders: list[dict[str, object]],
        *,
        qb_environment: str,
        qb_realm_id: str,
    ) -> _PurchaseOrderBatchRefs:
        refs = _PurchaseOrderBatchRefs()
        for raw_po in raw_purchase_orders:
            raw_qb_po_id = self._extract_str(raw_po.get("Id"))
            if raw_qb_po_id:
                refs.qb_object_ids.add(raw_qb_po_id)
                refs.scoped_qb_po_ids.add(
                    self._build_scoped_qb_id(
                        qb_environment=qb_environment,
                        qb_realm_id=qb_realm_id,
                        raw_id=raw_qb_po_id,
                    )
                )
                refs.po_numbers.add(
                    self._extract_str(raw_po.get("DocNumber")) or raw_qb_po_id
                )

            qb_vendor_id = self._extract_nested_str(raw_po.get("VendorRef"), "value")
            if qb_vendor_id:
                refs.qb_vendor_ids.add(qb_vendor_id)

            for raw_line in self._extract_lines(raw_po):
                detail = raw_line.get("ItemBasedExpenseLineDetail")
                if not isinstance(detail, dict):
                    detail = {}
                qb_item_ref = self._extract_nested_str(detail.get("ItemRef"), "value")
                if qb_item_ref:
                    refs.qb_item_ids.add(qb_item_ref)

                description = self._extract_str(raw_line.get("Description"))
                external_worker_id = self._extract_worker_id(description)
                if external_worker_id:
                    refs.external_worker_ids.add(external_worker_id)

                raw_line_id = self._extract_str(raw_line.get("Id")) or self._extract_str(
                    raw_line.get("LineNum")
                )
                if raw_line_id:
                    refs.qb_line_object_ids.add(raw_line_id)

                line_num = self._extract_int(raw_line.get("LineNum"))
                if line_num is not None:
                    refs.qb_line_nums.add(line_num)
        return refs

    def _build_vendor_lookup(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_vendor_ids: set[str],
    ) -> dict[str, Vendor]:
        if not qb_vendor_ids:
            return {}
        return {
            vendor.qb_vendor_id: vendor
            for vendor in self._db.query(Vendor)
            .filter(
                Vendor.qb_vendor_id.isnot(None),
                Vendor.qb_environment == qb_environment,
                Vendor.qb_realm_id == qb_realm_id,
                Vendor.qb_vendor_id.in_(qb_vendor_ids),
            )
            .all()
        }

    def _build_worker_lookups(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_item_ids: set[str],
        external_worker_ids: set[str],
    ) -> tuple[dict[str, Worker], dict[str, Worker]]:
        worker_by_qb_item_id: dict[str, Worker] = {}
        worker_by_external_id: dict[str, Worker] = {}
        workers: dict[object, Worker] = {}

        match_clauses = []
        if qb_item_ids:
            match_clauses.append(Worker.qb_item_id.in_(qb_item_ids))
        if external_worker_ids:
            match_clauses.append(Worker.external_worker_id.in_(external_worker_ids))

        if match_clauses:
            for worker in (
                self._db.query(Worker)
                .filter(
                    Worker.qb_environment == qb_environment,
                    Worker.qb_realm_id == qb_realm_id,
                    sa.or_(*match_clauses),
                )
                .all()
            ):
                workers[worker.worker_id] = worker

        for worker in workers.values():
            if worker.qb_item_id:
                worker_by_qb_item_id[worker.qb_item_id] = worker
            if worker.external_worker_id:
                worker_by_external_id[worker.external_worker_id] = worker
        return worker_by_qb_item_id, worker_by_external_id

    def _build_purchase_order_lookups(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_object_ids: set[str],
        po_numbers: set[str],
    ) -> tuple[dict[str, QuickbooksPurchaseOrder], dict[str, QuickbooksPurchaseOrder]]:
        existing_po_by_qb_id: dict[str, QuickbooksPurchaseOrder] = {}
        existing_po_by_number: dict[str, QuickbooksPurchaseOrder] = {}
        purchase_orders: dict[str, QuickbooksPurchaseOrder] = {}

        match_clauses = []
        if qb_object_ids:
            match_clauses.append(
                QuickbooksPurchaseOrder.qb_object_id.in_(qb_object_ids)
            )
        if po_numbers:
            match_clauses.append(QuickbooksPurchaseOrder.po_number.in_(po_numbers))

        if match_clauses:
            for purchase_order in (
                self._db.query(QuickbooksPurchaseOrder)
                .filter(
                    QuickbooksPurchaseOrder.qb_environment == qb_environment,
                    QuickbooksPurchaseOrder.qb_realm_id == qb_realm_id,
                    sa.or_(*match_clauses),
                )
                .all()
            ):
                purchase_orders[purchase_order.qb_po_id] = purchase_order

        for purchase_order in purchase_orders.values():
            existing_po_by_qb_id[
                purchase_order.qb_object_id or purchase_order.qb_po_id
            ] = purchase_order
            if purchase_order.po_number:
                existing_po_by_number[purchase_order.po_number] = purchase_order

        return existing_po_by_qb_id, existing_po_by_number

    def _build_purchase_order_line_lookups(
        self,
        *,
        qb_environment: str,
        qb_realm_id: str,
        qb_po_ids: set[str],
        qb_line_object_ids: set[str],
        qb_line_nums: set[int],
    ) -> tuple[
        dict[str, QuickbooksPurchaseOrderLine],
        dict[tuple[str, int], QuickbooksPurchaseOrderLine],
    ]:
        existing_line_by_qb_line_id: dict[str, QuickbooksPurchaseOrderLine] = {}
        existing_line_by_po_and_num: dict[tuple[str, int], QuickbooksPurchaseOrderLine] = {}
        lines: dict[str, QuickbooksPurchaseOrderLine] = {}

        match_clauses = []
        if qb_line_object_ids:
            match_clauses.append(
                QuickbooksPurchaseOrderLine.qb_line_object_id.in_(qb_line_object_ids)
            )
        if qb_line_nums:
            match_clauses.append(
                QuickbooksPurchaseOrderLine.qb_line_num.in_(qb_line_nums)
            )

        if qb_po_ids and match_clauses:
            for line in (
                self._db.query(QuickbooksPurchaseOrderLine)
                .filter(
                    QuickbooksPurchaseOrderLine.qb_environment == qb_environment,
                    QuickbooksPurchaseOrderLine.qb_realm_id == qb_realm_id,
                    QuickbooksPurchaseOrderLine.qb_po_id.in_(qb_po_ids),
                    sa.or_(*match_clauses),
                )
                .all()
            ):
                lines[line.qb_po_line_id] = line

        for line in lines.values():
            existing_line_by_qb_line_id[line.qb_po_line_id] = line
            if line.qb_line_object_id:
                existing_line_by_qb_line_id[
                    f"{line.qb_po_id}:{line.qb_line_object_id}"
                ] = line
            if line.qb_line_num is not None:
                existing_line_by_po_and_num[(line.qb_po_id, line.qb_line_num)] = line

        return existing_line_by_qb_line_id, existing_line_by_po_and_num

    def _fetch_all_purchase_orders(
        self,
        *,
        connection,
        updated_since: datetime | None = None,
    ) -> list[dict[str, object]]:
        start_position = 1
        purchase_orders: list[dict[str, object]] = []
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
                        f"SELECT * FROM PurchaseOrder{where_clause} "
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("PurchaseOrder", [])
            if not isinstance(batch, list):
                batch = []
            purchase_orders.extend(
                purchase_order
                for purchase_order in batch
                if isinstance(purchase_order, dict)
            )
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return purchase_orders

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

    def _resolve_vendor(
        self,
        raw_po: dict[str, object],
        vendor_lookup: dict[str, Vendor],
    ) -> Vendor:
        vendor_ref = raw_po.get("VendorRef")
        if not isinstance(vendor_ref, dict):
            raise ValueError("QuickBooks PurchaseOrder is missing VendorRef.")
        qb_vendor_id = self._extract_str(vendor_ref.get("value"))
        if qb_vendor_id is None:
            raise ValueError("QuickBooks PurchaseOrder VendorRef.value is missing.")

        vendor = vendor_lookup.get(qb_vendor_id)
        if vendor is None:
            raise ValueError(
                f"No local vendor found for QuickBooks VendorRef.value={qb_vendor_id}."
            )
        return vendor

    def _normalize_purchase_order(
        self,
        raw_po: dict[str, object],
        vendor_id,
        *,
        qb_environment: str,
        qb_realm_id: str,
    ) -> dict[str, object]:
        currency_ref = raw_po.get("CurrencyRef")
        meta = raw_po.get("MetaData")
        po_status = self._extract_str(raw_po.get("POStatus"))
        ap_account_ref = raw_po.get("APAccountRef")
        raw_qb_po_id = self._required_str(raw_po.get("Id"), "PurchaseOrder.Id")
        return {
            "qb_po_id": self._build_scoped_qb_id(
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
                raw_id=raw_qb_po_id,
            ),
            "vendor_id": vendor_id,
            "po_number": self._extract_str(raw_po.get("DocNumber"))
            or raw_qb_po_id,
            "currency_code": self._extract_nested_str(currency_ref, "value") or "USD",
            "status": self._map_header_status(po_status),
            "qb_doc_number": self._extract_str(raw_po.get("DocNumber")),
            "qb_object_id": raw_qb_po_id,
            "qb_txn_date": self._extract_date(raw_po.get("TxnDate")),
            "qb_sync_token": self._extract_str(raw_po.get("SyncToken")),
            "qb_environment": qb_environment,
            "qb_realm_id": qb_realm_id,
            "qb_total_amount": self._extract_decimal(raw_po.get("TotalAmt")),
            "qb_total_tax": self._extract_decimal(
                self._extract_nested_value(raw_po.get("TxnTaxDetail"), "TotalTax")
            ),
            "qb_global_tax_calculation": self._extract_str(
                raw_po.get("GlobalTaxCalculation")
            ),
            "qb_po_status": po_status,
            "qb_email_status": self._extract_str(raw_po.get("EmailStatus")),
            "qb_po_email": self._extract_nested_str(raw_po.get("POEmail"), "Address"),
            "qb_expected_date": self._extract_date(raw_po.get("ExpectedDate")),
            "qb_private_note": self._extract_str(raw_po.get("PrivateNote")),
            "qb_vendor_ref": self._extract_nested_str(raw_po.get("VendorRef"), "value"),
            "qb_ap_account_ref": self._extract_nested_str(ap_account_ref, "value"),
            "qb_ap_account_name": self._extract_nested_str(ap_account_ref, "name"),
            "qb_vendor_addr_json": self._dump_json(raw_po.get("VendorAddr")),
            "qb_ship_addr_json": self._dump_json(raw_po.get("ShipAddr")),
            "qb_tax_detail_json": self._dump_json(raw_po.get("TxnTaxDetail")),
            "qb_created_at": self._extract_metadata_datetime(meta, "CreateTime"),
            "qb_last_updated_at": self._extract_metadata_datetime(
                meta, "LastUpdatedTime"
            ),
            "synced_at": datetime.now().astimezone(),
        }

    def _normalize_purchase_order_line(
        self,
        *,
        raw_po: dict[str, object],
        raw_line: dict[str, object],
        vendor_id,
        qb_environment: str,
        qb_realm_id: str,
        worker_by_qb_item_id: dict[str, Worker],
        worker_by_external_id: dict[str, Worker],
    ) -> dict[str, object]:
        detail = raw_line.get("ItemBasedExpenseLineDetail")
        if not isinstance(detail, dict):
            detail = {}
        raw_qb_po_id = self._required_str(raw_po.get("Id"), "PurchaseOrder.Id")
        qb_po_id = self._build_scoped_qb_id(
            qb_environment=qb_environment,
            qb_realm_id=qb_realm_id,
            raw_id=raw_qb_po_id,
        )
        raw_line_id = self._extract_str(raw_line.get("Id")) or self._extract_str(
            raw_line.get("LineNum")
        )
        if raw_line_id is None:
            raise ValueError(
                f"QuickBooks PurchaseOrder {raw_qb_po_id} contains a line without Id or LineNum."
            )

        unit_price = self._extract_decimal(detail.get("UnitPrice"))
        qty = self._extract_decimal(detail.get("Qty"))
        line_amount = self._extract_decimal(raw_line.get("Amount"))
        po_status = self._extract_str(raw_po.get("POStatus"))
        description = self._extract_str(raw_line.get("Description"))
        qb_item_ref = self._extract_nested_str(detail.get("ItemRef"), "value")
        worker = self._resolve_worker(
            qb_item_ref=qb_item_ref,
            description=description,
            worker_by_qb_item_id=worker_by_qb_item_id,
            worker_by_external_id=worker_by_external_id,
        )
        week_start, week_end = self._extract_week_range(
            description,
            txn_date=self._extract_date(raw_po.get("TxnDate")),
        )

        return {
            "qb_po_line_id": f"{qb_po_id}:{raw_line_id}",
            "qb_po_id": qb_po_id,
            "vendor_id": vendor_id,
            "assignment_id": None,
            "worker_id": getattr(worker, "worker_id", None),
            "client_id": None,
            "candidate_name_snapshot": getattr(worker, "display_name", None),
            "week_start": week_start,
            "week_end": week_end,
            "hours_authorized": qty,
            "pay_rate": unit_price,
            "expected_amount": line_amount,
            "billed_amount": Decimal("0.00"),
            "remaining_amount": self._derive_remaining_amount(po_status, line_amount),
            "line_status": self._map_line_status(po_status),
            "qb_customer_ref": self._extract_nested_str(detail.get("CustomerRef"), "value"),
            "qb_class_ref": self._extract_nested_str(detail.get("ClassRef"), "value"),
            "qb_line_num": self._extract_int(raw_line.get("LineNum")),
            "qb_line_object_id": raw_line_id,
            "qb_line_amount": line_amount,
            "qb_description": description,
            "qb_detail_type": self._extract_str(raw_line.get("DetailType")),
            "qb_item_ref": qb_item_ref,
            "qb_tax_code_ref": self._extract_nested_str(detail.get("TaxCodeRef"), "value"),
            "qb_environment": qb_environment,
            "qb_realm_id": qb_realm_id,
            "external_worker_id": self._extract_worker_id(description)
            or getattr(worker, "external_worker_id", None),
            "work_order_id": self._extract_work_order_id(raw_po=raw_po, raw_line=raw_line),
            "synced_at": datetime.now().astimezone(),
        }

    @staticmethod
    def _extract_lines(raw_po: dict[str, object]) -> list[dict[str, object]]:
        lines = raw_po.get("Line", [])
        if not isinstance(lines, list):
            return []
        return [line for line in lines if isinstance(line, dict)]

    @staticmethod
    def _apply_updates(
        instance,
        values: dict[str, object],
        *,
        volatile_fields: set[str] | None = None,
    ) -> bool:
        volatile_fields = volatile_fields or set()
        changed = False
        for field_name, new_value in values.items():
            if field_name in volatile_fields:
                continue
            if getattr(instance, field_name) == new_value:
                continue
            setattr(instance, field_name, new_value)
            changed = True
        return changed

    @staticmethod
    def _has_changes(
        instance,
        values: dict[str, object],
        *,
        volatile_fields: set[str] | None = None,
    ) -> bool:
        volatile_fields = volatile_fields or set()
        return any(
            field_name not in volatile_fields
            and getattr(instance, field_name) != new_value
            for field_name, new_value in values.items()
        )

    def _persist_purchase_order_rows(
        self,
        rows: list[dict[str, object]],
        *,
        existing_po_by_qb_id: dict[str, QuickbooksPurchaseOrder],
        existing_po_by_number: dict[str, QuickbooksPurchaseOrder],
    ) -> None:
        if not rows:
            return
        if self._can_use_postgres_bulk_writes():
            self._bulk_upsert_rows(
                model=QuickbooksPurchaseOrder,
                rows=rows,
                primary_key_name="qb_po_id",
            )
            return

        for values in rows:
            purchase_order = existing_po_by_qb_id.get(
                values["qb_object_id"]
            ) or existing_po_by_number.get(values["po_number"])
            if purchase_order is None:
                purchase_order = QuickbooksPurchaseOrder(**values)
                self._db.add(purchase_order)
                existing_po_by_qb_id[
                    purchase_order.qb_object_id or purchase_order.qb_po_id
                ] = purchase_order
                if purchase_order.po_number:
                    existing_po_by_number[purchase_order.po_number] = purchase_order
                continue

            previous_po_number = purchase_order.po_number
            if self._apply_updates(
                purchase_order,
                values,
                volatile_fields={"synced_at"},
            ):
                purchase_order.synced_at = values["synced_at"]
            if previous_po_number and previous_po_number != purchase_order.po_number:
                existing_po_by_number.pop(previous_po_number, None)
            if purchase_order.po_number:
                existing_po_by_number[purchase_order.po_number] = purchase_order
            existing_po_by_qb_id[
                purchase_order.qb_object_id or purchase_order.qb_po_id
            ] = purchase_order

    def _persist_purchase_order_line_rows(
        self,
        rows: list[dict[str, object]],
        *,
        existing_line_by_qb_line_id: dict[str, QuickbooksPurchaseOrderLine],
        existing_line_by_po_and_num: dict[tuple[str, int], QuickbooksPurchaseOrderLine],
    ) -> None:
        if not rows:
            return
        if self._can_use_postgres_bulk_writes():
            self._bulk_upsert_rows(
                model=QuickbooksPurchaseOrderLine,
                rows=rows,
                primary_key_name="qb_po_line_id",
            )
            return

        for values in rows:
            line = existing_line_by_qb_line_id.get(values["qb_po_line_id"])
            qb_line_num = values.get("qb_line_num")
            if line is None and qb_line_num is not None:
                line = existing_line_by_po_and_num.get(
                    (values["qb_po_id"], qb_line_num)
                )

            if line is None:
                line = QuickbooksPurchaseOrderLine(**values)
                self._db.add(line)
                existing_line_by_qb_line_id[line.qb_po_line_id] = line
                if line.qb_line_object_id:
                    existing_line_by_qb_line_id[
                        f"{line.qb_po_id}:{line.qb_line_object_id}"
                    ] = line
                if line.qb_line_num is not None:
                    existing_line_by_po_and_num[(line.qb_po_id, line.qb_line_num)] = (
                        line
                    )
                continue

            old_line_key = (line.qb_po_id, line.qb_line_num)
            if self._apply_updates(
                line,
                values,
                volatile_fields={"synced_at"},
            ):
                line.synced_at = values["synced_at"]
                if old_line_key[1] is not None and old_line_key != (
                    line.qb_po_id,
                    line.qb_line_num,
                ):
                    existing_line_by_po_and_num.pop(old_line_key, None)
                existing_line_by_qb_line_id[line.qb_po_line_id] = line
                if line.qb_line_object_id:
                    existing_line_by_qb_line_id[
                        f"{line.qb_po_id}:{line.qb_line_object_id}"
                    ] = line
                if line.qb_line_num is not None:
                    existing_line_by_po_and_num[(line.qb_po_id, line.qb_line_num)] = (
                        line
                    )

    def _bulk_upsert_rows(
        self,
        *,
        model,
        rows: list[dict[str, object]],
        primary_key_name: str,
    ) -> None:
        table = model.__table__
        statement = pg_insert(table).values(rows)
        update_columns = {
            column.name: getattr(statement.excluded, column.name)
            for column in table.columns
            if column.name in rows[0] and column.name != primary_key_name
        }
        if "updated_at" in table.c:
            update_columns["updated_at"] = sa.func.now()
        statement = statement.on_conflict_do_update(
            index_elements=[table.c[primary_key_name]],
            set_=update_columns,
        )
        self._db.execute(statement)

    def _backfill_worker_vendors(self, worker_vendor_backfills: dict[object, object]) -> int:
        if not worker_vendor_backfills:
            return 0
        if self._can_use_postgres_bulk_writes():
            return self._backfill_worker_vendors_with_sql(worker_vendor_backfills)

        updated = 0
        for worker in (
            self._db.query(Worker)
            .filter(Worker.worker_id.in_(set(worker_vendor_backfills)))
            .all()
        ):
            if worker.vendor_id is not None:
                continue
            worker.vendor_id = worker_vendor_backfills.get(worker.worker_id)
            updated += 1
        return updated

    def _backfill_worker_vendors_with_sql(
        self,
        worker_vendor_backfills: dict[object, object],
    ) -> int:
        values_sql: list[str] = []
        params: dict[str, object] = {}
        for index, (worker_id, vendor_id) in enumerate(worker_vendor_backfills.items()):
            worker_param = f"worker_id_{index}"
            vendor_param = f"vendor_id_{index}"
            values_sql.append(
                f"(CAST(:{worker_param} AS uuid), CAST(:{vendor_param} AS uuid))"
            )
            params[worker_param] = worker_id
            params[vendor_param] = vendor_id

        statement = sa.text(
            """
            UPDATE workers
            SET vendor_id = backfills.vendor_id
            FROM (
                VALUES """ + ", ".join(values_sql) + """
            ) AS backfills(worker_id, vendor_id)
            WHERE workers.worker_id = backfills.worker_id
              AND workers.vendor_id IS NULL
            """
        )
        result = self._db.execute(statement, params)
        return result.rowcount or 0

    def _can_use_postgres_bulk_writes(self) -> bool:
        if not hasattr(self._db, "execute"):
            return False
        try:
            bind = self._db.get_bind()
        except Exception:
            return False
        return getattr(getattr(bind, "dialect", None), "name", None) == "postgresql"

    @staticmethod
    def _map_header_status(raw_status: str | None) -> PurchaseOrderStatus:
        normalized = (raw_status or "OPEN").strip().upper().replace(" ", "_")
        try:
            return PurchaseOrderStatus(normalized)
        except ValueError:
            return PurchaseOrderStatus.OPEN

    @staticmethod
    def _map_line_status(raw_status: str | None) -> PurchaseOrderLineStatus:
        normalized = (raw_status or "OPEN").strip().upper().replace(" ", "_")
        if normalized == PurchaseOrderStatus.CLOSED.value:
            return PurchaseOrderLineStatus.CLOSED
        if normalized == PurchaseOrderStatus.PARTIALLY_BILLED.value:
            return PurchaseOrderLineStatus.PARTIALLY_BILLED
        if normalized == PurchaseOrderStatus.CANCELLED.value:
            return PurchaseOrderLineStatus.CANCELLED
        return PurchaseOrderLineStatus.OPEN

    @staticmethod
    def _derive_remaining_amount(
        raw_status: str | None,
        line_amount: Decimal | None,
    ) -> Decimal | None:
        if line_amount is None:
            return None
        normalized = (raw_status or "").strip().upper().replace(" ", "_")
        if normalized in {
            PurchaseOrderStatus.CLOSED.value,
            PurchaseOrderStatus.CANCELLED.value,
        }:
            return Decimal("0.00")
        return line_amount

    def _resolve_worker(
        self,
        *,
        qb_item_ref: str | None,
        description: str | None,
        worker_by_qb_item_id: dict[str, Worker],
        worker_by_external_id: dict[str, Worker],
    ) -> Worker | None:
        if qb_item_ref:
            worker = worker_by_qb_item_id.get(qb_item_ref)
            if worker is not None:
                return worker

        external_worker_id = self._extract_worker_id(description)
        if external_worker_id:
            return worker_by_external_id.get(external_worker_id)
        return None

    def _extract_week_range(
        self,
        description: str | None,
        *,
        txn_date: date | None = None,
    ) -> tuple[date | None, date | None]:
        if not description:
            return None, None
        match = self.WEEK_PATTERN.search(description)
        if match:
            return self._extract_date(match.group(1)), self._extract_date(match.group(2))

        production_match = self.PRODUCTION_WEEK_PATTERN.search(description)
        if production_match:
            start_month, start_day, end_month, end_day, year = production_match.groups()
            start_year = int(year)
            if int(start_month) > int(end_month):
                start_year -= 1
            return (
                self._extract_date(f"{start_year}-{start_month}-{start_day}"),
                self._extract_date(f"{year}-{end_month}-{end_day}"),
            )

        week_end = self._extract_single_week_end_date(
            description,
            txn_date=txn_date,
        )
        if week_end is None:
            return None, None
        return week_end - timedelta(days=6), week_end

    @classmethod
    def _extract_single_week_end_date(
        cls,
        description: str,
        *,
        txn_date: date | None,
    ) -> date | None:
        match = cls.PRODUCTION_WEEK_END_PATTERN.search(description)
        if not match:
            return None
        first_part, second_part, year_part = (int(part) for part in match.groups())
        candidates = (
            cls._build_date(year_part, second_part, first_part),
            cls._build_date(year_part, first_part, second_part),
        )
        valid_candidates = [
            candidate for candidate in candidates if candidate is not None
        ]
        if txn_date is not None and txn_date in valid_candidates:
            return txn_date
        unique_candidates = set(valid_candidates)
        if len(unique_candidates) == 1:
            return valid_candidates[0]
        return None

    @staticmethod
    def _build_date(
        year: int,
        month: int,
        day: int,
    ) -> date | None:
        try:
            return date(year, month, day)
        except ValueError:
            return None

    def _extract_worker_id(self, description: str | None) -> str | None:
        if not description:
            return None
        match = self.WORKER_ID_PATTERN.search(description)
        if not match:
            return None
        return match.group(1).strip() or None

    def _extract_work_order_id(
        self,
        *,
        raw_po: dict[str, object],
        raw_line: dict[str, object],
    ) -> str | None:
        candidates = (
            self._extract_str(raw_line.get("Description")),
            self._extract_str(raw_po.get("PrivateNote")),
        )
        for text in candidates:
            if not text:
                continue
            marker = "WORK ORDER:"
            if marker not in text:
                continue
            suffix = text.split(marker, 1)[1].split("|", 1)[0].strip()
            if suffix:
                return suffix
        return None

    @staticmethod
    def _extract_nested_str(value: object, child_key: str) -> str | None:
        if not isinstance(value, dict):
            return None
        child = value.get(child_key)
        if child is None:
            return None
        text = str(child).strip()
        return text or None

    @staticmethod
    def _extract_nested_value(value: object, child_key: str) -> object | None:
        if not isinstance(value, dict):
            return None
        return value.get(child_key)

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

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text = QuickbooksPurchaseOrderSyncService._extract_str(value)
        if text is None:
            raise ValueError(f"{field_name} is required in the QuickBooks payload.")
        return text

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
    def _extract_metadata_datetime(
        metadata: object,
        field_name: str,
    ) -> datetime | None:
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
    def _dump_json(value: object) -> str | None:
        if value is None:
            return None
        try:
            return json.dumps(value)
        except TypeError:
            return None

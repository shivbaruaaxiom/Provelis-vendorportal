from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models.enums import QuickbooksSyncTriggerSource
from app.models.quickbooks_bill_payment import QuickbooksBillPayment
from app.models.quickbooks_bill_payment_link import QuickbooksBillPaymentLink
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_sync import (
    QuickbooksSyncCounts,
    QuickbooksSyncResult,
    QuickbooksSyncRunner,
)


class QuickbooksBillPaymentSyncService:
    ENTITY_NAME = "BillPayment"
    PAGE_SIZE = 100
    INCREMENTAL_OVERLAP = timedelta(minutes=10)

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

    def sync_bill_payments(
        self,
        *,
        trigger_source: QuickbooksSyncTriggerSource = QuickbooksSyncTriggerSource.MANUAL,
        full_sync: bool = False,
    ) -> QuickbooksSyncResult:
        return self._sync_runner.run(
            entity_name=self.ENTITY_NAME,
            trigger_source=trigger_source,
            operation=lambda: self._sync_bill_payments(full_sync=full_sync),
        )

    def _sync_bill_payments(self, *, full_sync: bool = False) -> QuickbooksSyncCounts:
        counts = QuickbooksSyncCounts()
        connection = self._quickbooks_client.get_active_connection()
        qb_realm_id = self._required_str(
            getattr(connection, "realm_id", None),
            "QuickBooks connection realm_id",
        )
        updated_since = None if full_sync else self._get_incremental_sync_start(
            qb_realm_id=qb_realm_id,
        )

        for raw_payment in self._fetch_all_bill_payments(
            connection=connection,
            updated_since=updated_since,
        ):
            counts.fetched += 1
            normalized_payment = self._normalize_bill_payment(raw_payment)
            existing_payment = (
                self._db.query(QuickbooksBillPayment)
                .filter(
                    QuickbooksBillPayment.qb_bill_payment_id
                    == normalized_payment["qb_bill_payment_id"]
                )
                .first()
            )

            if existing_payment is None:
                self._db.add(QuickbooksBillPayment(**normalized_payment))
                counts.inserted += 1
            else:
                if self._apply_updates(existing_payment, normalized_payment):
                    counts.updated += 1

            if self._sync_links(
                qb_bill_payment_id=normalized_payment["qb_bill_payment_id"],
                raw_payment=raw_payment,
            ):
                counts.updated += 1

        return counts

    def _fetch_all_bill_payments(
        self,
        *,
        connection,
        updated_since: datetime | None = None,
    ) -> list[dict[str, object]]:
        start_position = 1
        bill_payments: list[dict[str, object]] = []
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
                        f"SELECT * FROM BillPayment{where_clause} "
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("BillPayment", [])
            if not isinstance(batch, list):
                batch = []

            bill_payments.extend(item for item in batch if isinstance(item, dict))
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return bill_payments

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

    def _normalize_bill_payment(self, raw_payment: dict[str, object]) -> dict[str, object]:
        currency_ref = raw_payment.get("CurrencyRef")
        metadata = raw_payment.get("MetaData")
        vendor_ref = raw_payment.get("VendorRef")
        qb_vendor_ref = self._extract_nested_str(vendor_ref, "value")
        return {
            "qb_bill_payment_id": self._required_str(raw_payment.get("Id"), "BillPayment.Id"),
            "vendor_id": self._resolve_vendor_id(qb_vendor_ref),
            "qb_vendor_ref": qb_vendor_ref,
            "txn_date": self._extract_date(raw_payment.get("TxnDate")),
            "currency_code": self._extract_nested_str(currency_ref, "value") or "USD",
            "total_amount": self._extract_decimal(raw_payment.get("TotalAmt")),
            "private_note": self._extract_str(raw_payment.get("PrivateNote")),
            "pay_type": self._extract_str(raw_payment.get("PayType")),
            "check_num": self._extract_str(raw_payment.get("CheckNum")),
            "payment_ref_num": self._extract_str(raw_payment.get("PaymentRefNum")),
            "qb_sync_token": self._extract_str(raw_payment.get("SyncToken")),
            "qb_created_at": self._extract_metadata_datetime(metadata, "CreateTime"),
            "qb_last_updated_at": self._extract_metadata_datetime(
                metadata, "LastUpdatedTime"
            ),
            "synced_at": datetime.now().astimezone(),
            "raw_payload_json": self._dump_json(raw_payment),
        }

    def _resolve_vendor_id(self, qb_vendor_ref: str | None):
        if qb_vendor_ref is None:
            return None
        vendor = self._db.query(Vendor).filter(Vendor.qb_vendor_id == qb_vendor_ref).first()
        if vendor is None:
            return None
        return vendor.vendor_id

    def _sync_links(self, *, qb_bill_payment_id: str, raw_payment: dict[str, object]) -> bool:
        normalized_links = self._normalize_links(
            qb_bill_payment_id=qb_bill_payment_id,
            raw_payment=raw_payment,
        )
        existing_links = (
            self._db.query(QuickbooksBillPaymentLink)
            .filter(QuickbooksBillPaymentLink.qb_bill_payment_id == qb_bill_payment_id)
            .all()
        )
        existing_by_key = {
            (link.linked_txn_id, link.linked_txn_type): link
            for link in existing_links
        }
        changed = False
        for link_data in normalized_links:
            key = (link_data["linked_txn_id"], link_data["linked_txn_type"])
            existing = existing_by_key.get(key)
            if existing is None:
                self._db.add(QuickbooksBillPaymentLink(**link_data))
                changed = True
                continue
            if self._apply_updates(existing, link_data):
                changed = True

        return changed

    def _normalize_links(
        self,
        *,
        qb_bill_payment_id: str,
        raw_payment: dict[str, object],
    ) -> list[dict[str, object]]:
        links: list[dict[str, object]] = []
        for line in self._extract_lines(raw_payment):
            linked_txns = line.get("LinkedTxn", [])
            if not isinstance(linked_txns, list):
                continue
            line_amount = self._extract_decimal(line.get("Amount"))
            for linked_txn in linked_txns:
                if not isinstance(linked_txn, dict):
                    continue
                linked_txn_id = self._extract_str(linked_txn.get("TxnId"))
                if linked_txn_id is None:
                    continue
                linked_txn_type = self._extract_str(linked_txn.get("TxnType"))
                links.append(
                    {
                        "qb_bill_payment_id": qb_bill_payment_id,
                        "qb_bill_id": (
                            linked_txn_id
                            if (linked_txn_type or "").strip().lower() == "bill"
                            else None
                        ),
                        "linked_txn_id": linked_txn_id,
                        "linked_txn_type": linked_txn_type,
                        "linked_txn_line_id": self._extract_str(linked_txn.get("TxnLineId")),
                        "linked_amount": line_amount,
                        "detail_json": self._dump_json(linked_txn),
                    }
                )
        return links

    @staticmethod
    def _extract_lines(raw_payment: dict[str, object]) -> list[dict[str, object]]:
        lines = raw_payment.get("Line", [])
        if not isinstance(lines, list):
            return []
        return [line for line in lines if isinstance(line, dict)]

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
    def _extract_nested_str(value: object, child_key: str) -> str | None:
        if not isinstance(value, dict):
            return None
        child = value.get(child_key)
        if child is None:
            return None
        text_value = str(child).strip()
        return text_value or None

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text_value = str(value).strip()
        return text_value or None

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text_value = QuickbooksBillPaymentSyncService._extract_str(value)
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
    def _format_qbo_datetime(value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return (
            value.astimezone(UTC)
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.models.enums import (
    QuickbooksSyncTriggerSource,
    VendorPaymentReleaseBasis,
    VendorStatus,
    VendorTermsSource,
)
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.vendor_terms import VendorTerms
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_sync import (
    QuickbooksSyncCounts,
    QuickbooksSyncResult,
    QuickbooksSyncRunner,
)


class QuickbooksVendorSyncService:
    ENTITY_NAME = "Vendor"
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

    def sync_vendors(
        self,
        *,
        trigger_source: QuickbooksSyncTriggerSource = QuickbooksSyncTriggerSource.MANUAL,
        full_sync: bool = False,
    ) -> QuickbooksSyncResult:
        return self._sync_runner.run(
            entity_name=self.ENTITY_NAME,
            trigger_source=trigger_source,
            operation=lambda: self._sync_vendors(full_sync=full_sync),
        )

    def _sync_vendors(self, *, full_sync: bool = False) -> QuickbooksSyncCounts:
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

        all_raw_vendors = self._fetch_all_vendors(
            connection=connection,
            updated_since=updated_since,
        )
        counts.fetched = len(all_raw_vendors)
        if not all_raw_vendors:
            return counts

        fetched_vendor_ids = {
            qb_vendor_id
            for raw_vendor in all_raw_vendors
            if (qb_vendor_id := self._extract_str(raw_vendor.get("Id"))) is not None
        }

        # Pre-load existing vendors in this batch to avoid N+1 queries.
        existing_vendor_lookup: dict[str, Vendor] = {
            v.qb_vendor_id: v
            for v in self._db.query(Vendor)
            .filter(
                Vendor.qb_vendor_id.isnot(None),
                Vendor.qb_environment == qb_environment,
                Vendor.qb_realm_id == qb_realm_id,
                Vendor.qb_vendor_id.in_(fetched_vendor_ids),
            )
            .all()
        }

        # Scope QB-mirrored VendorTerms to just the vendors in this batch
        # (avoids a full-table scan of every QB_MIRROR term row).
        existing_qb_terms_by_vendor_id: dict[object, list[VendorTerms]] = {}
        existing_vendor_ids = [
            v.vendor_id for v in existing_vendor_lookup.values()
        ]
        if existing_vendor_ids:
            for term in (
                self._db.query(VendorTerms)
                .filter(
                    VendorTerms.source == VendorTermsSource.QB_MIRROR,
                    VendorTerms.vendor_id.in_(existing_vendor_ids),
                )
                .all()
            ):
                existing_qb_terms_by_vendor_id.setdefault(
                    term.vendor_id, []
                ).append(term)

        # Only paginate QuickBooks Terms if at least one fetched vendor
        # actually carries a TermRef — saves an API round-trip otherwise.
        needs_terms = any(
            isinstance(raw_vendor.get("TermRef"), dict)
            for raw_vendor in all_raw_vendors
        )
        terms_by_id: dict[str, dict[str, object]] = (
            self._fetch_terms_by_id(connection=connection) if needs_terms else {}
        )

        for raw_vendor in all_raw_vendors:
            normalized_vendor = self._normalize_vendor(
                raw_vendor,
                qb_environment=qb_environment,
                qb_realm_id=qb_realm_id,
            )
            qb_vendor_id = normalized_vendor["qb_vendor_id"]
            existing_vendor = existing_vendor_lookup.get(qb_vendor_id)

            if existing_vendor is None:
                existing_vendor = Vendor(**normalized_vendor)
                self._db.add(existing_vendor)
                self._db.flush()
                counts.inserted += 1
            elif self._apply_vendor_updates(existing_vendor, normalized_vendor):
                counts.updated += 1

            self._sync_vendor_term(
                vendor=existing_vendor,
                raw_vendor=raw_vendor,
                terms_by_id=terms_by_id,
                existing_qb_terms=existing_qb_terms_by_vendor_id.get(
                    existing_vendor.vendor_id, []
                ),
            )

        return counts

    def _fetch_terms_by_id(self, *, connection) -> dict[str, dict[str, object]]:
        start_position = 1
        terms_by_id: dict[str, dict[str, object]] = {}

        while True:
            payload = self._quickbooks_client.request_company_json(
                method="GET",
                realm_id=connection.realm_id,
                company_path="/query",
                query={
                    "query": (
                        "SELECT * FROM Term "
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("Term", [])
            if not isinstance(batch, list):
                batch = []

            for raw_term in batch:
                if not isinstance(raw_term, dict):
                    continue
                term_id = self._extract_str(raw_term.get("Id"))
                if term_id:
                    terms_by_id[term_id] = raw_term
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return terms_by_id

    def _fetch_all_vendors(
        self,
        *,
        connection,
        updated_since: datetime | None = None,
    ) -> list[dict[str, object]]:
        start_position = 1
        vendors: list[dict[str, object]] = []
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
                        f"SELECT * FROM Vendor{where_clause} "
                        f"STARTPOSITION {start_position} MAXRESULTS {self.PAGE_SIZE}"
                    )
                },
            )
            query_response = payload.get("QueryResponse", {})
            batch = query_response.get("Vendor", [])
            if not isinstance(batch, list):
                batch = []

            vendors.extend(
                vendor for vendor in batch if isinstance(vendor, dict)
            )
            if len(batch) < self.PAGE_SIZE:
                break
            start_position += self.PAGE_SIZE

        return vendors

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

    def _normalize_vendor(
        self,
        raw_vendor: dict[str, object],
        *,
        qb_environment: str,
        qb_realm_id: str,
    ) -> dict[str, object]:
        qb_active = raw_vendor.get("Active")
        vendor_name = (
            self._extract_str(raw_vendor.get("DisplayName"))
            or self._extract_str(raw_vendor.get("CompanyName"))
            or self._build_person_name(raw_vendor)
            or self._extract_str(raw_vendor.get("PrintOnCheckName"))
            or "Unnamed QuickBooks Vendor"
        )

        return {
            "qb_vendor_id": self._extract_str(raw_vendor.get("Id")),
            "qb_display_name": self._extract_str(raw_vendor.get("DisplayName")),
            "qb_company_name": self._extract_str(raw_vendor.get("CompanyName")),
            "qb_primary_email": self._extract_nested_str(
                raw_vendor, "PrimaryEmailAddr", "Address"
            ),
            "qb_primary_phone": self._extract_nested_str(
                raw_vendor, "PrimaryPhone", "FreeFormNumber"
            ),
            "qb_account_number": self._extract_str(raw_vendor.get("AcctNum")),
            "qb_t4a_eligible": self._extract_bool(raw_vendor.get("T4AEligible")),
            "qb_t5018_eligible": self._extract_bool(raw_vendor.get("T5018Eligible")),
            "qb_sync_token": self._extract_str(raw_vendor.get("SyncToken")),
            "qb_environment": qb_environment,
            "qb_realm_id": qb_realm_id,
            "qb_active": qb_active if isinstance(qb_active, bool) else None,
            "qb_created_at": self._extract_metadata_datetime(
                raw_vendor, "CreateTime"
            ),
            "qb_last_updated_at": self._extract_metadata_datetime(
                raw_vendor, "LastUpdatedTime"
            ),
            "currency_code": self._extract_nested_str(raw_vendor, "CurrencyRef", "value"),
            "payment_terms_text": self._extract_nested_str(raw_vendor, "TermRef", "name"),
            "qb_bill_addr_line1": self._extract_nested_str(raw_vendor, "BillAddr", "Line1"),
            "qb_bill_addr_line2": self._extract_nested_str(raw_vendor, "BillAddr", "Line2"),
            "qb_bill_addr_city": self._extract_nested_str(raw_vendor, "BillAddr", "City"),
            "qb_bill_addr_country_sub_division_code": self._extract_nested_str(
                raw_vendor, "BillAddr", "CountrySubDivisionCode"
            ),
            "qb_bill_addr_postal_code": self._extract_nested_str(
                raw_vendor, "BillAddr", "PostalCode"
            ),
            "qb_bill_addr_country": self._extract_nested_str(raw_vendor, "BillAddr", "Country"),
            "vendor_name": vendor_name,
            "status": VendorStatus.ACTIVE
            if qb_active is not False
            else VendorStatus.INACTIVE,
        }

    def _apply_vendor_updates(
        self,
        vendor: Vendor,
        normalized_vendor: dict[str, object],
    ) -> bool:
        changed = False
        for field_name, new_value in normalized_vendor.items():
            if getattr(vendor, field_name) == new_value:
                continue
            setattr(vendor, field_name, new_value)
            changed = True
        return changed

    def _sync_vendor_term(
        self,
        *,
        vendor: Vendor,
        raw_vendor: dict[str, object],
        terms_by_id: dict[str, dict[str, object]],
        existing_qb_terms: list[VendorTerms],
    ) -> None:
        term_ref = raw_vendor.get("TermRef")
        if not isinstance(term_ref, dict):
            vendor.payment_terms_text = None
            return

        qb_term_id = self._extract_str(term_ref.get("value"))
        term_name = self._extract_str(term_ref.get("name"))
        if qb_term_id is None:
            vendor.payment_terms_text = term_name
            return

        raw_term = terms_by_id.get(qb_term_id, {})
        payment_terms_days = self._extract_int(raw_term.get("DueDays"))
        effective_from = (
            vendor.qb_last_updated_at.date()
            if vendor.qb_last_updated_at is not None
            else vendor.qb_created_at.date()
            if vendor.qb_created_at is not None
            else datetime.now(UTC).date()
        )
        normalized = {
            "vendor_id": vendor.vendor_id,
            "source": VendorTermsSource.QB_MIRROR,
            "effective_from": effective_from,
            "effective_to": None,
            "billing_frequency": None,
            "invoice_calendar_rule": None,
            "work_week_start_day": None,
            "work_week_end_day": None,
            "payment_terms_days": payment_terms_days,
            "payment_terms_text": term_name or self._extract_str(raw_term.get("Name")),
            "payment_release_basis": VendorPaymentReleaseBasis.RECEIPT_OF_INVOICE,
            "contingent_on_client_payment": None,
            "payout_policy": None,
            "currency_code": vendor.currency_code,
            "payment_method": None,
            "payment_notes": (
                f"QuickBooks Term Id: {qb_term_id}"
                if qb_term_id
                else None
            ),
            "is_active": True,
            "is_default": False,
        }
        vendor.payment_terms_text = normalized["payment_terms_text"]

        primary_term = existing_qb_terms[0] if existing_qb_terms else None
        if primary_term is None:
            self._db.add(VendorTerms(**normalized))
        else:
            for field_name, value in normalized.items():
                if getattr(primary_term, field_name) == value:
                    continue
                setattr(primary_term, field_name, value)

    @staticmethod
    def _extract_nested_str(
        raw_vendor: dict[str, object],
        parent_key: str,
        child_key: str,
    ) -> str | None:
        parent = raw_vendor.get(parent_key)
        if not isinstance(parent, dict):
            return None
        return QuickbooksVendorSyncService._extract_str(parent.get(child_key))

    @staticmethod
    def _extract_metadata_datetime(
        raw_vendor: dict[str, object],
        field_name: str,
    ) -> datetime | None:
        metadata = raw_vendor.get("MetaData")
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
    def _build_person_name(raw_vendor: dict[str, object]) -> str | None:
        given_name = QuickbooksVendorSyncService._extract_str(raw_vendor.get("GivenName"))
        family_name = QuickbooksVendorSyncService._extract_str(raw_vendor.get("FamilyName"))
        name_parts = [part for part in (given_name, family_name) if part]
        if not name_parts:
            return None
        return " ".join(name_parts)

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
    def _extract_int(value: object) -> int | None:
        if value is None:
            return None
        try:
            return int(value)
        except Exception:
            return None

    @staticmethod
    def _extract_bool(value: object) -> bool | None:
        return value if isinstance(value, bool) else None

    @staticmethod
    def _extract_str(value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _required_str(value: object, field_name: str) -> str:
        text = QuickbooksVendorSyncService._extract_str(value)
        if text is None:
            raise ValueError(f"{field_name} is required.")
        return text

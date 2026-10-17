from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session, joinedload

from app.models.enums import VendorChangeRequestStatus, VendorChangeRequestType
from app.models.internal_user import InternalUser
from app.models.vendor import Vendor
from app.models.vendor_change_request import VendorChangeRequest
from app.models.vendor_user import VendorUser
from app.schemas.vendor_change_requests import (
    BillAddressPayload,
    VendorAccountResponse,
    VendorChangeRequestItem,
)
from app.services.quickbooks_vendor_update import (
    QuickbooksBillAddress,
    QuickbooksVendorUpdateService,
)

# Maps the friendly API/JSON address keys to the QuickBooks BillAddr sub-fields and
# back to our local vendor columns.
_ADDRESS_KEYS = ("line1", "line2", "city", "state", "postal_code", "country")


class VendorChangeRequestServiceError(Exception):
    def __init__(self, detail: str, *, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class VendorChangeRequestService:
    def __init__(
        self,
        *,
        db: Session,
        quickbooks_vendor_update_service: QuickbooksVendorUpdateService | None = None,
    ) -> None:
        self._db = db
        self._qb_update = quickbooks_vendor_update_service

    # ----- vendor-facing -----

    def get_account_overview(self, *, vendor_id: UUID) -> VendorAccountResponse:
        vendor = self._get_vendor(vendor_id=vendor_id)
        has_pending = (
            self._db.query(VendorChangeRequest.change_request_id)
            .filter(
                VendorChangeRequest.vendor_id == vendor_id,
                VendorChangeRequest.request_type == VendorChangeRequestType.BILL_TO_ADDRESS,
                VendorChangeRequest.status == VendorChangeRequestStatus.PENDING_REVIEW,
            )
            .first()
            is not None
        )
        return VendorAccountResponse(
            vendor_id=vendor.vendor_id,
            vendor_name=vendor.vendor_name,
            bill_address=self._vendor_bill_address(vendor),
            payment_terms_text=vendor.payment_terms_text,
            has_pending_bill_address_request=has_pending,
            linked_to_quickbooks=bool(vendor.qb_vendor_id),
        )

    def create_bill_address_request(
        self,
        *,
        vendor_id: UUID,
        requested_by_user_id: UUID,
        proposed: BillAddressPayload,
    ) -> VendorChangeRequest:
        vendor = self._get_vendor(vendor_id=vendor_id)
        if not vendor.qb_vendor_id:
            raise VendorChangeRequestServiceError(
                "This vendor is not linked to QuickBooks yet, so account changes "
                "cannot be requested.",
                status_code=409,
            )

        proposed_value = self._normalize_address(proposed)
        if not proposed_value.get("line1") or not proposed_value.get("city"):
            raise VendorChangeRequestServiceError(
                "A bill-to address change needs at least a street address (line 1) and a city."
            )

        existing_pending = (
            self._db.query(VendorChangeRequest)
            .filter(
                VendorChangeRequest.vendor_id == vendor_id,
                VendorChangeRequest.request_type == VendorChangeRequestType.BILL_TO_ADDRESS,
                VendorChangeRequest.status == VendorChangeRequestStatus.PENDING_REVIEW,
            )
            .first()
        )
        if existing_pending is not None:
            raise VendorChangeRequestServiceError(
                "There is already a pending bill-to address change awaiting review.",
                status_code=409,
            )

        change_request = VendorChangeRequest(
            vendor_id=vendor_id,
            request_type=VendorChangeRequestType.BILL_TO_ADDRESS,
            status=VendorChangeRequestStatus.PENDING_REVIEW,
            current_value=self._normalize_address(self._vendor_bill_address(vendor)),
            proposed_value=proposed_value,
            requested_by_user_id=requested_by_user_id,
            requested_at=datetime.now(UTC),
        )
        self._db.add(change_request)
        self._db.commit()
        self._db.refresh(change_request)
        return change_request

    def list_for_vendor(self, *, vendor_id: UUID) -> list[VendorChangeRequest]:
        return (
            self._db.query(VendorChangeRequest)
            .options(
                joinedload(VendorChangeRequest.requested_by_user),
                joinedload(VendorChangeRequest.reviewed_by_internal_user),
            )
            .filter(VendorChangeRequest.vendor_id == vendor_id)
            .order_by(VendorChangeRequest.requested_at.desc())
            .all()
        )

    # ----- axiom-facing -----

    def list_pending(self) -> list[VendorChangeRequest]:
        return (
            self._db.query(VendorChangeRequest)
            .options(
                joinedload(VendorChangeRequest.vendor),
                joinedload(VendorChangeRequest.requested_by_user),
            )
            .filter(VendorChangeRequest.status == VendorChangeRequestStatus.PENDING_REVIEW)
            .order_by(VendorChangeRequest.requested_at.asc())
            .all()
        )

    def approve(
        self,
        *,
        change_request_id: UUID,
        current_internal_user: InternalUser,
    ) -> VendorChangeRequest:
        change_request = self._get_pending_request(change_request_id=change_request_id)
        vendor = self._get_vendor(vendor_id=change_request.vendor_id)
        if not vendor.qb_vendor_id:
            raise VendorChangeRequestServiceError(
                "This vendor is not linked to QuickBooks, so the change cannot be applied.",
                status_code=409,
            )
        if self._qb_update is None:
            raise VendorChangeRequestServiceError(
                "QuickBooks integration is not available.", status_code=503
            )

        proposed = change_request.proposed_value or {}
        # Write to QuickBooks first; only persist locally if QB accepts the change.
        result = self._qb_update.update_bill_address(
            qb_vendor_id=vendor.qb_vendor_id,
            bill_addr=QuickbooksBillAddress(
                line1=proposed.get("line1"),
                line2=proposed.get("line2"),
                city=proposed.get("city"),
                country_sub_division_code=proposed.get("state"),
                postal_code=proposed.get("postal_code"),
                country=proposed.get("country"),
            ),
        )

        self._apply_updated_vendor(vendor=vendor, raw_vendor=result.raw_vendor)
        change_request.status = VendorChangeRequestStatus.APPROVED
        change_request.reviewed_by_internal_user_id = current_internal_user.internal_user_id
        change_request.reviewed_at = datetime.now(UTC)
        self._db.commit()
        self._db.refresh(change_request)
        return change_request

    def reject(
        self,
        *,
        change_request_id: UUID,
        current_internal_user: InternalUser,
        review_note: str | None,
    ) -> VendorChangeRequest:
        change_request = self._get_pending_request(change_request_id=change_request_id)
        change_request.status = VendorChangeRequestStatus.REJECTED
        change_request.reviewed_by_internal_user_id = current_internal_user.internal_user_id
        change_request.reviewed_at = datetime.now(UTC)
        change_request.review_note = review_note
        self._db.commit()
        self._db.refresh(change_request)
        return change_request

    # ----- mapping helpers -----

    def to_item(self, change_request: VendorChangeRequest) -> VendorChangeRequestItem:
        requested_by = getattr(change_request, "requested_by_user", None)
        reviewed_by = getattr(change_request, "reviewed_by_internal_user", None)
        vendor = getattr(change_request, "vendor", None)
        return VendorChangeRequestItem(
            change_request_id=change_request.change_request_id,
            vendor_id=change_request.vendor_id,
            vendor_name=vendor.vendor_name if vendor is not None else None,
            request_type=self._enum_value(change_request.request_type),
            status=self._enum_value(change_request.status),
            current_value=change_request.current_value,
            proposed_value=change_request.proposed_value,
            requested_by_name=requested_by.full_name if requested_by is not None else None,
            reviewed_by_name=reviewed_by.full_name if reviewed_by is not None else None,
            review_note=change_request.review_note,
            requested_at=change_request.requested_at,
            reviewed_at=change_request.reviewed_at,
        )

    def _get_vendor(self, *, vendor_id: UUID) -> Vendor:
        vendor = self._db.query(Vendor).filter(Vendor.vendor_id == vendor_id).first()
        if vendor is None:
            raise VendorChangeRequestServiceError("Vendor not found.", status_code=404)
        return vendor

    def _get_pending_request(self, *, change_request_id: UUID) -> VendorChangeRequest:
        change_request = (
            self._db.query(VendorChangeRequest)
            .filter(VendorChangeRequest.change_request_id == change_request_id)
            .first()
        )
        if change_request is None:
            raise VendorChangeRequestServiceError("Change request not found.", status_code=404)
        if change_request.status != VendorChangeRequestStatus.PENDING_REVIEW:
            raise VendorChangeRequestServiceError(
                "This change request has already been reviewed.", status_code=409
            )
        return change_request

    @staticmethod
    def _vendor_bill_address(vendor: Vendor) -> BillAddressPayload:
        return BillAddressPayload(
            line1=vendor.qb_bill_addr_line1,
            line2=vendor.qb_bill_addr_line2,
            city=vendor.qb_bill_addr_city,
            state=vendor.qb_bill_addr_country_sub_division_code,
            postal_code=vendor.qb_bill_addr_postal_code,
            country=vendor.qb_bill_addr_country,
        )

    @staticmethod
    def _normalize_address(address: BillAddressPayload | dict) -> dict:
        if isinstance(address, BillAddressPayload):
            raw = address.model_dump()
        else:
            raw = dict(address)
        normalized: dict[str, str | None] = {}
        for key in _ADDRESS_KEYS:
            value = raw.get(key)
            cleaned = value.strip() if isinstance(value, str) else value
            normalized[key] = cleaned or None
        return normalized

    def _apply_updated_vendor(self, *, vendor: Vendor, raw_vendor: dict) -> None:
        bill_addr = raw_vendor.get("BillAddr")
        if isinstance(bill_addr, dict):
            vendor.qb_bill_addr_line1 = self._str(bill_addr.get("Line1"))
            vendor.qb_bill_addr_line2 = self._str(bill_addr.get("Line2"))
            vendor.qb_bill_addr_city = self._str(bill_addr.get("City"))
            vendor.qb_bill_addr_country_sub_division_code = self._str(
                bill_addr.get("CountrySubDivisionCode")
            )
            vendor.qb_bill_addr_postal_code = self._str(bill_addr.get("PostalCode"))
            vendor.qb_bill_addr_country = self._str(bill_addr.get("Country"))

        sync_token = raw_vendor.get("SyncToken")
        if sync_token is not None:
            vendor.qb_sync_token = str(sync_token)
        self._db.add(vendor)

    @staticmethod
    def _str(value: object) -> str | None:
        if value is None:
            return None
        text_value = str(value).strip()
        return text_value or None

    @staticmethod
    def _enum_value(value: object) -> str:
        return value.value if hasattr(value, "value") else str(value)

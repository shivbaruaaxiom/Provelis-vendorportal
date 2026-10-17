from __future__ import annotations

from dataclasses import dataclass

from app.services.quickbooks_client import QuickbooksClient, QuickbooksClientError


@dataclass(slots=True)
class QuickbooksBillAddress:
    line1: str | None = None
    line2: str | None = None
    city: str | None = None
    country_sub_division_code: str | None = None
    postal_code: str | None = None
    country: str | None = None


@dataclass(slots=True)
class QuickbooksVendorUpdateResult:
    realm_id: str
    raw_vendor: dict


class QuickbooksVendorUpdateError(Exception):
    def __init__(self, detail: str, *, status_code: int = 502) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class QuickbooksVendorUpdateService:
    """Writes vendor changes back to QuickBooks (the source of truth).

    QuickBooks Vendor updates replace the whole entity unless ``sparse: true`` is
    supplied, so every update here is a sparse update carrying only the changed field.
    A fresh ``SyncToken`` is read live immediately before writing to avoid stale-token
    conflicts (HTTP 409) when QuickBooks has changed since our last sync.
    """

    def __init__(self, *, quickbooks_client: QuickbooksClient) -> None:
        self._client = quickbooks_client

    def update_bill_address(
        self,
        *,
        qb_vendor_id: str,
        bill_addr: QuickbooksBillAddress,
    ) -> QuickbooksVendorUpdateResult:
        connection = self._client.get_active_connection()
        sync_token = self._read_current_sync_token(
            realm_id=connection.realm_id, qb_vendor_id=qb_vendor_id
        )

        payload = self._build_bill_address_payload(
            qb_vendor_id=qb_vendor_id, sync_token=sync_token, bill_addr=bill_addr
        )

        try:
            response = self._client.request_company_json(
                method="POST",
                realm_id=connection.realm_id,
                company_path="/vendor",
                json_body=payload,
            )
        except QuickbooksClientError as exc:
            raise QuickbooksVendorUpdateError(
                f"QuickBooks rejected the vendor update: {exc}",
                status_code=getattr(exc, "status_code", 502) or 502,
            ) from exc

        updated = response.get("Vendor") if isinstance(response, dict) else None
        if not isinstance(updated, dict):
            raise QuickbooksVendorUpdateError(
                "QuickBooks did not return the updated vendor."
            )
        return QuickbooksVendorUpdateResult(realm_id=connection.realm_id, raw_vendor=updated)

    @staticmethod
    def _build_bill_address_payload(
        *,
        qb_vendor_id: str,
        sync_token: str,
        bill_addr: QuickbooksBillAddress,
    ) -> dict[str, object]:
        address_fields = {
            "Line1": bill_addr.line1,
            "Line2": bill_addr.line2,
            "City": bill_addr.city,
            "CountrySubDivisionCode": bill_addr.country_sub_division_code,
            "PostalCode": bill_addr.postal_code,
            "Country": bill_addr.country,
        }
        return {
            "Id": qb_vendor_id,
            "SyncToken": sync_token,
            # sparse=true => only BillAddr is touched; all other vendor fields are
            # preserved. BillAddr itself is replaced wholesale, so a blank sub-field
            # is cleared in QuickBooks.
            "sparse": True,
            "BillAddr": {
                key: value
                for key, value in address_fields.items()
                if value is not None and str(value).strip()
            },
        }

    def _read_current_sync_token(self, *, realm_id: str, qb_vendor_id: str) -> str:
        try:
            current = self._client.request_company_json(
                method="GET",
                realm_id=realm_id,
                company_path=f"/vendor/{qb_vendor_id}",
            )
        except QuickbooksClientError as exc:
            raise QuickbooksVendorUpdateError(
                f"Could not read the vendor from QuickBooks: {exc}",
                status_code=getattr(exc, "status_code", 502) or 502,
            ) from exc

        vendor_obj = current.get("Vendor") if isinstance(current, dict) else None
        sync_token = (
            vendor_obj.get("SyncToken") if isinstance(vendor_obj, dict) else None
        )
        if not sync_token:
            raise QuickbooksVendorUpdateError(
                "QuickBooks did not return a SyncToken for the vendor."
            )
        return str(sync_token)

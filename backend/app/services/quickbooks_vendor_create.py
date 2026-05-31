from __future__ import annotations

from dataclasses import dataclass

from app.schemas.quickbooks import QuickbooksVendorCreateInput
from app.services.quickbooks_client import QuickbooksClient


@dataclass(slots=True)
class QuickbooksVendorCreateResult:
    realm_id: str
    created: list[dict[str, object]]


class QuickbooksVendorCreateService:
    def __init__(self, *, quickbooks_client: QuickbooksClient) -> None:
        self._quickbooks_client = quickbooks_client

    def create_vendors(
        self,
        *,
        vendors: list[QuickbooksVendorCreateInput],
    ) -> QuickbooksVendorCreateResult:
        connection = self._quickbooks_client.get_active_connection()
        created: list[dict[str, object]] = []

        for vendor in vendors:
            payload = self._build_vendor_payload(vendor)
            response = self._quickbooks_client.request_company_json(
                method="POST",
                realm_id=connection.realm_id,
                company_path="/vendor",
                json_body=payload,
            )
            created.append(response)

        return QuickbooksVendorCreateResult(
            realm_id=connection.realm_id,
            created=created,
        )

    def _build_vendor_payload(
        self,
        vendor: QuickbooksVendorCreateInput,
    ) -> dict[str, object]:
        display_name = vendor.vendor_name.strip()
        company_name = (vendor.company_name or display_name).strip()
        print_on_check_name = (vendor.print_on_check_name or company_name).strip()

        payload: dict[str, object] = {
            "DisplayName": display_name,
            "CompanyName": company_name,
            "PrintOnCheckName": print_on_check_name,
        }

        if vendor.primary_email:
            payload["PrimaryEmailAddr"] = {"Address": vendor.primary_email.strip()}
        if vendor.primary_phone:
            payload["PrimaryPhone"] = {"FreeFormNumber": vendor.primary_phone.strip()}
        if vendor.mobile_phone:
            payload["Mobile"] = {"FreeFormNumber": vendor.mobile_phone.strip()}
        if vendor.website_uri:
            payload["WebAddr"] = {"URI": vendor.website_uri.strip()}
        if vendor.tax_identifier:
            payload["TaxIdentifier"] = vendor.tax_identifier.strip()
        if vendor.account_number:
            payload["AcctNum"] = vendor.account_number.strip()
        if vendor.given_name:
            payload["GivenName"] = vendor.given_name.strip()
        if vendor.family_name:
            payload["FamilyName"] = vendor.family_name.strip()
        if vendor.title:
            payload["Title"] = vendor.title.strip()
        if vendor.suffix:
            payload["Suffix"] = vendor.suffix.strip()
        if vendor.bill_addr:
            bill_addr = {
                "Line1": self._clean_optional(vendor.bill_addr.line1),
                "Line2": self._clean_optional(vendor.bill_addr.line2),
                "Line3": self._clean_optional(vendor.bill_addr.line3),
                "City": self._clean_optional(vendor.bill_addr.city),
                "Country": self._clean_optional(vendor.bill_addr.country),
                "CountrySubDivisionCode": self._clean_optional(
                    vendor.bill_addr.country_sub_division_code
                ),
                "PostalCode": self._clean_optional(vendor.bill_addr.postal_code),
            }
            payload["BillAddr"] = {
                key: value for key, value in bill_addr.items() if value
            }

        return payload

    @staticmethod
    def _clean_optional(value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

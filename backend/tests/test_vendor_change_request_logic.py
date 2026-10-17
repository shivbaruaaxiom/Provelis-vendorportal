from app.schemas.vendor_change_requests import BillAddressPayload
from app.services.quickbooks_vendor_update import (
    QuickbooksBillAddress,
    QuickbooksVendorUpdateService,
)
from app.services.vendor_change_requests import VendorChangeRequestService


def test_qb_payload_is_sparse_and_carries_sync_token() -> None:
    payload = QuickbooksVendorUpdateService._build_bill_address_payload(
        qb_vendor_id="42",
        sync_token="7",
        bill_addr=QuickbooksBillAddress(
            line1="100 Main St",
            city="Austin",
            country_sub_division_code="TX",
            postal_code="78701",
            country="US",
        ),
    )
    assert payload["Id"] == "42"
    assert payload["SyncToken"] == "7"
    assert payload["sparse"] is True  # critical: prevents wiping other vendor fields
    assert payload["BillAddr"] == {
        "Line1": "100 Main St",
        "City": "Austin",
        "CountrySubDivisionCode": "TX",
        "PostalCode": "78701",
        "Country": "US",
    }


def test_qb_payload_drops_blank_address_fields() -> None:
    payload = QuickbooksVendorUpdateService._build_bill_address_payload(
        qb_vendor_id="1",
        sync_token="0",
        bill_addr=QuickbooksBillAddress(line1="1 A St", line2="  ", city="Reno"),
    )
    assert "Line2" not in payload["BillAddr"]
    assert payload["BillAddr"] == {"Line1": "1 A St", "City": "Reno"}


def test_normalize_address_trims_and_nulls_empty() -> None:
    normalized = VendorChangeRequestService._normalize_address(
        BillAddressPayload(line1="  10 Oak  ", line2="", city="Denver", postal_code="  ")
    )
    assert normalized == {
        "line1": "10 Oak",
        "line2": None,
        "city": "Denver",
        "state": None,
        "postal_code": None,
        "country": None,
    }

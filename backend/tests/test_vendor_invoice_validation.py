from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_internal_user, get_vendor_invoice_service
from app.main import app
from app.models.enums import (
    InternalUserRole,
    MatchStatus,
    VendorBillingFrequency,
    VendorInvoiceStatus,
)
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.vendor_billing_period import VendorBillingPeriod
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.services.vendor_invoices import VendorInvoiceStatusService


def _invoice_line(**overrides) -> VendorInvoiceLine:
    return VendorInvoiceLine(
        invoice_line_id=overrides.get("invoice_line_id", uuid4()),
        invoice_id=overrides.get("invoice_id", uuid4()),
        qb_po_line_id=overrides.get("qb_po_line_id"),
        worker_id=overrides.get("worker_id", uuid4()),
        external_worker_id=overrides.get("external_worker_id", "DUMMYWK001"),
        candidate_name_snapshot=overrides.get("candidate_name_snapshot", "Dummy, Alpha"),
        week_start=overrides.get("week_start", date(2026, 3, 2)),
        week_end=overrides.get("week_end", date(2026, 3, 8)),
        hours_billed=overrides.get("hours_billed", Decimal("8.00")),
        pay_rate=overrides.get("pay_rate", Decimal("50.0000")),
        line_amount=overrides.get("line_amount", Decimal("400.00")),
        match_status=overrides.get("match_status", MatchStatus.MATCHED),
        match_reason_code=overrides.get("match_reason_code"),
    )


def _po_line(**overrides) -> QuickbooksPurchaseOrderLine:
    return QuickbooksPurchaseOrderLine(
        qb_po_line_id=overrides.get("qb_po_line_id", "DA-PO-301:1"),
        qb_po_id=overrides.get("qb_po_id", "DA-PO-301"),
        vendor_id=overrides.get("vendor_id", uuid4()),
        worker_id=overrides.get("worker_id"),
        client_id=overrides.get("client_id"),
        assignment_id=overrides.get("assignment_id"),
        external_worker_id=overrides.get("external_worker_id", "DUMMYWK001"),
        work_order_id=overrides.get("work_order_id"),
        candidate_name_snapshot=overrides.get("candidate_name_snapshot", "Dummy, Alpha"),
        week_start=overrides.get("week_start", date(2026, 3, 2)),
        week_end=overrides.get("week_end", date(2026, 3, 8)),
        hours_authorized=overrides.get("hours_authorized", Decimal("8.00")),
        pay_rate=overrides.get("pay_rate", Decimal("50.0000")),
        expected_amount=overrides.get("expected_amount", Decimal("400.00")),
        billed_amount=overrides.get("billed_amount", Decimal("0.00")),
        remaining_amount=overrides.get("remaining_amount", Decimal("400.00")),
        line_status=overrides.get("line_status", "OPEN"),
        qb_line_num=overrides.get("qb_line_num", 1),
        qb_line_amount=overrides.get("qb_line_amount", Decimal("400.00")),
        qb_description=overrides.get("qb_description", "Dummy, Alpha weekly PO"),
        qb_detail_type=overrides.get("qb_detail_type", "ItemBasedExpenseLineDetail"),
        qb_item_ref=overrides.get("qb_item_ref", "101"),
        qb_tax_code_ref=overrides.get("qb_tax_code_ref", "NON"),
        synced_at=overrides.get("synced_at", datetime.now(UTC)),
    )


def _billing_period(**overrides) -> VendorBillingPeriod:
    return VendorBillingPeriod(
        billing_period_id=overrides.get("billing_period_id", uuid4()),
        billing_frequency=overrides.get("billing_frequency", VendorBillingFrequency.MONTHLY),
        period_label=overrides.get("period_label", "Mar-26"),
        period_year=overrides.get("period_year", 2026),
        period_sequence=overrides.get("period_sequence", 3),
        period_start=overrides.get("period_start", date(2026, 3, 2)),
        period_end=overrides.get("period_end", date(2026, 3, 29)),
        scheduled_pay_date=overrides.get("scheduled_pay_date"),
        is_active=overrides.get("is_active", True),
    )


def test_find_matching_po_line_matches_worker_and_week() -> None:
    worker_id = uuid4()
    line = _invoice_line(worker_id=worker_id)
    po_line = _po_line(worker_id=worker_id)

    matched = VendorInvoiceStatusService._find_matching_po_line(
        line=line,
        po_lines_by_id={po_line.qb_po_line_id: po_line},
        po_lines=[po_line],
    )

    assert matched is not None
    assert matched.qb_po_line_id == po_line.qb_po_line_id


def test_evaluate_invoice_line_match_returns_matched_for_exact_match() -> None:
    line = _invoice_line()
    po_line = _po_line(worker_id=line.worker_id)

    status, reason = VendorInvoiceStatusService._evaluate_invoice_line_match(
        line=line,
        po_line=po_line,
        duplicate_po_line_ids=set(),
    )

    assert status == MatchStatus.MATCHED
    assert reason is None


def test_evaluate_invoice_line_match_returns_mismatch_reason() -> None:
    line = _invoice_line(pay_rate=Decimal("55.0000"))
    po_line = _po_line(worker_id=line.worker_id)

    status, reason = VendorInvoiceStatusService._evaluate_invoice_line_match(
        line=line,
        po_line=po_line,
        duplicate_po_line_ids=set(),
    )

    assert status == MatchStatus.MISMATCH
    assert reason == "RATE_MISMATCH"


def test_evaluate_invoice_line_match_returns_duplicate() -> None:
    line = _invoice_line()
    po_line = _po_line(worker_id=line.worker_id)

    status, reason = VendorInvoiceStatusService._evaluate_invoice_line_match(
        line=line,
        po_line=po_line,
        duplicate_po_line_ids={po_line.qb_po_line_id},
    )

    assert status == MatchStatus.DUPLICATE
    assert reason == "PO_LINE_ALREADY_INVOICED"


def test_select_po_backed_periods_returns_only_periods_with_open_po_weeks() -> None:
    march = _billing_period(
        period_label="Mar-26",
        period_year=2026,
        period_sequence=3,
        period_start=date(2026, 3, 2),
        period_end=date(2026, 3, 29),
    )
    april = _billing_period(
        period_label="Apr-26",
        period_year=2026,
        period_sequence=4,
        period_start=date(2026, 3, 30),
        period_end=date(2026, 4, 26),
    )
    po_line = _po_line(
        week_start=date(2026, 3, 9),
        week_end=date(2026, 3, 15),
    )

    periods = VendorInvoiceStatusService._select_po_backed_periods(
        po_lines=[po_line],
        periods=[march, april],
    )

    assert [period.period_label for period in periods] == ["Mar-26"]


def test_po_line_belongs_to_period_requires_full_week_within_period() -> None:
    period = _billing_period(
        period_start=date(2026, 3, 1),
        period_end=date(2026, 3, 29),
    )
    po_line = _po_line(
        week_start=date(2026, 2, 23),
        week_end=date(2026, 3, 1),
    )

    assert (
        VendorInvoiceStatusService._po_line_belongs_to_period(
            po_line=po_line,
            period=period,
        )
        is True
    )


def test_po_line_belongs_to_period_excludes_week_when_week_end_is_outside_period() -> None:
    period = _billing_period(
        period_start=date(2026, 3, 1),
        period_end=date(2026, 3, 29),
    )
    po_line = _po_line(
        week_start=date(2026, 3, 30),
        week_end=date(2026, 4, 5),
    )

    assert (
        VendorInvoiceStatusService._po_line_belongs_to_period(
            po_line=po_line,
            period=period,
        )
        is False
    )


def test_po_blocking_statuses_keep_exception_invoices_locked() -> None:
    blocking_statuses = set(VendorInvoiceStatusService._po_blocking_invoice_statuses())

    assert VendorInvoiceStatus.EXCEPTION in blocking_statuses
    assert VendorInvoiceStatus.CORRECTION_NEEDED in blocking_statuses
    assert VendorInvoiceStatus.REJECTED in blocking_statuses
    assert VendorInvoiceStatus.CLOSED not in blocking_statuses


def test_po_blocking_statuses_keep_processed_invoices_locked() -> None:
    blocking_statuses = set(VendorInvoiceStatusService._po_blocking_invoice_statuses())

    assert VendorInvoiceStatus.SUBMITTED in blocking_statuses
    assert VendorInvoiceStatus.VALIDATED in blocking_statuses
    assert VendorInvoiceStatus.QB_CREATED in blocking_statuses
    assert VendorInvoiceStatus.PAID in blocking_statuses


def test_derive_duplicate_invoice_reason_code_combines_period_and_number_conflicts() -> None:
    line = _invoice_line(
        worker_id=uuid4(),
        external_worker_id="WK-6602",
    )

    reason = VendorInvoiceStatusService._derive_duplicate_invoice_reason_code(
        line=line,
        duplicate_period_targets={
            "worker_ids": {line.worker_id},
            "external_worker_ids": set(),
        },
        duplicate_invoice_number_targets={
            "worker_ids": set(),
            "external_worker_ids": {line.external_worker_id},
        },
    )

    assert reason == "DUPLICATE_BILLING_PERIOD|DUPLICATE_INVOICE_NUMBER"


def test_derive_duplicate_invoice_reason_code_returns_none_without_conflicts() -> None:
    line = _invoice_line(
        worker_id=uuid4(),
        external_worker_id="WK-7701",
    )

    reason = VendorInvoiceStatusService._derive_duplicate_invoice_reason_code(
        line=line,
        duplicate_period_targets={
            "worker_ids": set(),
            "external_worker_ids": set(),
        },
        duplicate_invoice_number_targets={
            "worker_ids": set(),
            "external_worker_ids": set(),
        },
    )

    assert reason is None


def test_build_billing_period_weeks_returns_calendar_weeks_for_period() -> None:
    service = VendorInvoiceStatusService(db=SimpleNamespace())
    period = _billing_period(
        period_start=date(2026, 3, 2),
        period_end=date(2026, 3, 29),
    )
    worker = SimpleNamespace(default_pay_rate=Decimal("50.0000"))

    weeks = service._build_billing_period_weeks(worker=worker, period=period)

    assert [(row["week_start"], row["week_end"]) for row in weeks] == [
        (date(2026, 3, 2), date(2026, 3, 8)),
        (date(2026, 3, 9), date(2026, 3, 15)),
        (date(2026, 3, 16), date(2026, 3, 22)),
        (date(2026, 3, 23), date(2026, 3, 29)),
    ]


def test_build_vendor_validation_message_softens_no_matching_po() -> None:
    message = VendorInvoiceStatusService._build_vendor_validation_message(
        reason_codes=["NO_MATCHING_PO_LINE"]
    )

    assert "could not be validated for this worker" in message
    assert "NO_MATCHING_PO_LINE" not in message


class FakeValidationService:
    def validate_vendor_invoice(self, *, invoice_id):
        return {
            "invoice_id": str(invoice_id),
            "status": "VALIDATED",
            "validated_at": "2026-04-01T00:00:00Z",
            "matched_line_count": 4,
            "exception_line_count": 0,
            "lines": [],
        }


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def test_validate_vendor_invoice_endpoint_uses_internal_auth(client: TestClient) -> None:
    invoice_id = uuid4()
    app.dependency_overrides[get_current_internal_user] = lambda: SimpleNamespace(
        internal_user_id=uuid4(),
        role=InternalUserRole.SUPER_ADMIN,
    )
    app.dependency_overrides[get_vendor_invoice_service] = lambda: FakeValidationService()

    response = client.post(f"/api/v1/axiom/vendor-invoices/{invoice_id}/validate")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "VALIDATED"
    assert payload["matched_line_count"] == 4

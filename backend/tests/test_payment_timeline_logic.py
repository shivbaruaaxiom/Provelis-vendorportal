from app.models.enums import VendorInvoiceStatus
from app.services.vendor_invoices import VendorInvoiceStatusService

# Stage order: submitted, reviewed, approved, scheduled, paid


def _states(status: VendorInvoiceStatus) -> list[str]:
    return VendorInvoiceStatusService._payment_timeline_states(status)


def test_submitted_marks_first_stage_done_and_review_current() -> None:
    assert _states(VendorInvoiceStatus.SUBMITTED) == [
        "completed",
        "current",
        "upcoming",
        "upcoming",
        "upcoming",
    ]


def test_validated_advances_to_approved_current() -> None:
    assert _states(VendorInvoiceStatus.VALIDATED) == [
        "completed",
        "completed",
        "current",
        "upcoming",
        "upcoming",
    ]


def test_approved_awaiting_payment_makes_scheduled_current() -> None:
    assert _states(VendorInvoiceStatus.APPROVED_AWAITING_CLIENT_PAYMENT) == [
        "completed",
        "completed",
        "completed",
        "current",
        "upcoming",
    ]


def test_qb_created_makes_paid_current() -> None:
    assert _states(VendorInvoiceStatus.QB_CREATED) == [
        "completed",
        "completed",
        "completed",
        "completed",
        "current",
    ]


def test_paid_marks_all_complete() -> None:
    assert _states(VendorInvoiceStatus.PAID) == ["completed"] * 5
    assert _states(VendorInvoiceStatus.CLOSED) == ["completed"] * 5


def test_exception_blocks_at_review_stage() -> None:
    assert _states(VendorInvoiceStatus.EXCEPTION) == [
        "completed",
        "blocked",
        "upcoming",
        "upcoming",
        "upcoming",
    ]
    assert _states(VendorInvoiceStatus.REJECTED)[1] == "blocked"
    assert _states(VendorInvoiceStatus.CORRECTION_NEEDED)[1] == "blocked"


def test_draft_has_no_completed_stage() -> None:
    assert _states(VendorInvoiceStatus.DRAFT) == [
        "current",
        "upcoming",
        "upcoming",
        "upcoming",
        "upcoming",
    ]

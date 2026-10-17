from app.services.vendor_compliance_documents import VendorComplianceDocumentService

THRESHOLDS = [30, 14, 7, 1]


def _decide(days: int, current_stage: int | None):
    return VendorComplianceDocumentService._decide_expiry_alert(
        days_until_expiry=days,
        thresholds_days=THRESHOLDS,
        current_stage=current_stage,
    )


def test_no_alert_when_outside_widest_threshold() -> None:
    assert _decide(45, None) == ("none", None)


def test_first_alert_uses_most_urgent_applicable_threshold() -> None:
    # 10 days out falls inside 30 and 14; the nearest applicable bucket is 14.
    assert _decide(10, None) == ("expiring", 14)


def test_does_not_repeat_same_threshold() -> None:
    # Already alerted at stage 14; 9 days out is still in the 14 bucket -> no re-alert.
    assert _decide(9, 14) == ("none", None)


def test_alerts_again_after_crossing_into_nearer_threshold() -> None:
    # Already alerted at 14; now inside the 7 bucket -> alert and advance the stage.
    assert _decide(7, 14) == ("expiring", 7)
    assert _decide(1, 7) == ("expiring", 1)


def test_expired_takes_precedence() -> None:
    assert _decide(-1, 1) == ("expired", None)
    assert _decide(-30, None) == ("expired", None)


def test_exact_threshold_boundary_is_inclusive() -> None:
    assert _decide(30, None) == ("expiring", 30)
    assert _decide(1, 7) == ("expiring", 1)

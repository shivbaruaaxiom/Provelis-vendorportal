from app.services.vendor_onboarding import VendorOnboardingService

STEP_KEYS = {"compliance_documents", "submit_invoice", "review_workers"}


def test_build_steps_returns_three_known_steps() -> None:
    steps = VendorOnboardingService._build_steps(
        compliance_complete=False,
        invoice_complete=False,
        has_workers=False,
    )
    assert {step.key for step in steps} == STEP_KEYS
    assert all(step.complete is False for step in steps)
    assert all(step.action_href.startswith("/vendor/") for step in steps)


def test_build_steps_reflects_each_flag() -> None:
    steps = VendorOnboardingService._build_steps(
        compliance_complete=True,
        invoice_complete=False,
        has_workers=True,
    )
    by_key = {step.key: step.complete for step in steps}
    assert by_key == {
        "compliance_documents": True,
        "submit_invoice": False,
        "review_workers": True,
    }


def test_all_complete_when_every_flag_true() -> None:
    steps = VendorOnboardingService._build_steps(
        compliance_complete=True,
        invoice_complete=True,
        has_workers=True,
    )
    assert all(step.complete for step in steps)

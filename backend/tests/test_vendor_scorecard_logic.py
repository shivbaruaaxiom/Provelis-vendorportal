from app.services.vendor_scorecards import VendorScorecardService


def test_rate_handles_zero_denominator() -> None:
    assert VendorScorecardService._rate(0, 0) is None
    assert VendorScorecardService._rate(5, 0) is None


def test_rate_is_clamped_and_rounded() -> None:
    assert VendorScorecardService._rate(9, 10) == 0.9
    assert VendorScorecardService._rate(1, 3) == 0.3333
    # negative numerator clamps to 0 (defensive)
    assert VendorScorecardService._rate(-2, 10) == 0.0


def test_overall_score_averages_available_rates() -> None:
    assert VendorScorecardService._overall_score(1.0, 0.5) == 0.75
    # only one dimension available -> that dimension is the score
    assert VendorScorecardService._overall_score(0.8, None) == 0.8
    assert VendorScorecardService._overall_score(None, 0.4) == 0.4
    # nothing measurable
    assert VendorScorecardService._overall_score(None, None) is None

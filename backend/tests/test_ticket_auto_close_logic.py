from datetime import datetime, timezone

from app.services.ticketing import TicketingService


def test_add_business_days_skips_weekends() -> None:
    started_at = datetime(2026, 4, 17, 12, 0, tzinfo=timezone.utc)  # Friday

    warning_deadline = TicketingService._add_business_days(started_at, 3)
    close_deadline = TicketingService._add_business_days(started_at, 5)

    assert warning_deadline == datetime(2026, 4, 22, 12, 0, tzinfo=timezone.utc)
    assert close_deadline == datetime(2026, 4, 24, 12, 0, tzinfo=timezone.utc)


def test_add_business_days_same_day_for_zero() -> None:
    started_at = datetime(2026, 4, 21, 9, 30, tzinfo=timezone.utc)

    assert TicketingService._add_business_days(started_at, 0) == started_at

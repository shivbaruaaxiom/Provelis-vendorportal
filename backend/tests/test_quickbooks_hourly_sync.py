from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace

from app.core.config import Settings
from app.models.quickbooks_scheduler_control import QuickbooksSchedulerControl
from app.services.quickbooks_hourly_sync import QuickbooksHourlySyncService


class DummySession:
    controls: dict[str, QuickbooksSchedulerControl] = {}

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        del exc_type, exc, tb

    def get(self, model, key):
        if model is QuickbooksSchedulerControl:
            return self.controls.get(key)
        return None

    def add(self, item) -> None:
        if isinstance(item, QuickbooksSchedulerControl):
            self.controls[item.scheduler_key] = item

    def commit(self) -> None:
        return None

    def close(self) -> None:
        return None


class RecordingSyncService:
    def __init__(self, recorder: list[tuple[str, object]]) -> None:
        self._recorder = recorder

    def sync_purchase_orders(self, *, trigger_source) -> SimpleNamespace:
        self._recorder.append(("purchase_orders", trigger_source))
        return _result()

    def sync_vendors(self, *, trigger_source) -> SimpleNamespace:
        self._recorder.append(("vendors", trigger_source))
        return _result()

    def sync_workers(self, *, trigger_source) -> SimpleNamespace:
        self._recorder.append(("workers", trigger_source))
        return _result()

    def sync_bills(self, *, trigger_source) -> SimpleNamespace:
        self._recorder.append(("bills", trigger_source))
        return _result()


def _result() -> SimpleNamespace:
    return SimpleNamespace(
        records_fetched=1,
        records_inserted=1,
        records_updated=0,
        records_deleted=0,
        status="SUCCESS",
    )


def test_hourly_sync_seconds_until_top_of_hour() -> None:
    now = datetime(2026, 4, 15, 10, 15, 30, tzinfo=UTC)

    delay = QuickbooksHourlySyncService._seconds_until_next_run(now=now, minute=0)

    assert delay == 2670


def test_hourly_sync_runs_only_configured_entities() -> None:
    DummySession.controls = {}
    recorder: list[tuple[str, object]] = []
    settings = Settings(
        QB_HOURLY_SYNC_ENABLED=True,
        QB_HOURLY_SYNC_MINUTE=0,
        QB_HOURLY_SYNC_ENTITIES=["purchase_orders", "workers", "bills"],
    )

    service = QuickbooksHourlySyncService(
        settings=settings,
        session_factory=lambda: DummySession(),
        oauth_service=object(),
        sync_service_factories={
            "purchase_orders": lambda _db, _client: RecordingSyncService(recorder),
            "workers": lambda _db, _client: RecordingSyncService(recorder),
            "vendors": lambda _db, _client: RecordingSyncService(recorder),
            "bills": lambda _db, _client: RecordingSyncService(recorder),
        },
    )

    service.run_once()

    assert [entity for entity, _trigger in recorder] == [
        "purchase_orders",
        "workers",
        "bills",
    ]


def test_hourly_sync_can_start_and_stop_at_runtime() -> None:
    async def run_check() -> None:
        DummySession.controls = {}
        settings = Settings(
            QB_HOURLY_SYNC_ENABLED=True,
            QB_HOURLY_SYNC_MINUTE=0,
            QB_HOURLY_SYNC_ENTITIES=["vendors"],
        )
        service = QuickbooksHourlySyncService(
            settings=settings,
            session_factory=lambda: DummySession(),
            oauth_service=object(),
            sync_service_factories={
                "vendors": lambda _db, _client: RecordingSyncService([]),
            },
        )

        assert service.is_configured is True
        assert service.is_running is False

        before_start = datetime.now().astimezone()
        await service.start(reset_interval=True)

        assert service.is_running is True
        assert service.next_run_at is not None
        assert 3590 <= (service.next_run_at - before_start).total_seconds() <= 3610

        await service.stop()

        assert service.is_running is False
        assert service.next_run_at is None

    asyncio.run(run_check())


def test_hourly_sync_pause_persists_and_resume_clears_pause() -> None:
    async def run_check() -> None:
        DummySession.controls = {}
        settings = Settings(
            QB_HOURLY_SYNC_ENABLED=True,
            QB_HOURLY_SYNC_MINUTE=0,
            QB_HOURLY_SYNC_ENTITIES=["vendors"],
        )
        service = QuickbooksHourlySyncService(
            settings=settings,
            session_factory=lambda: DummySession(),
            oauth_service=object(),
            sync_service_factories={
                "vendors": lambda _db, _client: RecordingSyncService([]),
            },
        )

        await service.pause()

        assert service.is_paused is True
        assert service.is_running is False

        await service.start(reset_interval=True)

        assert service.is_running is False

        await service.resume(reset_interval=True)

        assert service.is_paused is False
        assert service.is_running is True

        await service.stop()

    asyncio.run(run_check())


def test_settings_accept_comma_separated_hourly_sync_entities() -> None:
    settings = Settings(
        QB_HOURLY_SYNC_ENABLED=True,
        QB_HOURLY_SYNC_MINUTE=0,
        QB_HOURLY_SYNC_ENTITIES="purchase_orders, vendors, workers , bills",
    )

    assert settings.qb_hourly_sync_entities == [
        "purchase_orders",
        "vendors",
        "workers",
        "bills",
    ]

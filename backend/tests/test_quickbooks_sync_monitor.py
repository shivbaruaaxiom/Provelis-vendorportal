from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

from app.core.config import Settings
from app.models.enums import QuickbooksSyncStatus, QuickbooksSyncTriggerSource
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.services.quickbooks_sync_monitor import QuickbooksSyncMonitorService


class FakeIntegrationService:
    def __init__(self, connection) -> None:
        self._connection = connection

    def get_connection_status(self, _db):
        return self._connection


class FakeQuery:
    def __init__(self, session: FakeSession, model) -> None:
        self._session = session
        self._model = model
        self._criteria = []
        self._sort_desc = False

    def filter(self, *criteria):
        self._criteria.extend(criteria)
        return self

    def order_by(self, *_args):
        self._sort_desc = True
        return self

    def all(self):
        items = list(self._session.store[self._model])
        values = {
            getattr(criterion.left, "key", None): criterion.right.value
            for criterion in self._criteria
            if hasattr(criterion, "left") and hasattr(criterion, "right")
        }
        realm_id = values.get("realm_id")
        if realm_id is not None:
            items = [item for item in items if item.realm_id == realm_id]
        if self._sort_desc and self._model is QuickbooksSyncRun:
            items.sort(key=lambda item: item.started_at, reverse=True)
        return items


class FakeSession:
    def __init__(self) -> None:
        self.store = {
            QuickbooksSyncState: [],
            QuickbooksSyncRun: [],
        }

    def query(self, model):
        return FakeQuery(self, model)


def test_sync_monitor_returns_entity_state_and_recent_runs() -> None:
    session = FakeSession()
    now = datetime(2026, 4, 15, 9, 30, tzinfo=UTC)
    run_id = uuid4()
    session.store[QuickbooksSyncState].append(
        QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id='realm-123',
            entity_name='Vendor',
            last_successful_sync_at=now,
            last_started_at=now,
            last_status=QuickbooksSyncStatus.SUCCESS,
            last_error=None,
            last_run_id=run_id,
        )
    )
    session.store[QuickbooksSyncRun].append(
        QuickbooksSyncRun(
            sync_run_id=run_id,
            realm_id='realm-123',
            entity_name='Vendor',
            trigger_source=QuickbooksSyncTriggerSource.SCHEDULED,
            status=QuickbooksSyncStatus.SUCCESS,
            started_at=now,
            finished_at=now,
            records_fetched=10,
            records_upserted=7,
            records_deleted=1,
            error=None,
        )
    )

    service = QuickbooksSyncMonitorService(
        db=session,
        settings=Settings(
            QB_HOURLY_SYNC_ENABLED=True,
            QB_HOURLY_SYNC_MINUTE=0,
            QB_HOURLY_SYNC_ENTITIES=['purchase_orders', 'vendors', 'bills'],
        ),
        integration_service=FakeIntegrationService(
            SimpleNamespace(
                id=uuid4(),
                realm_id='realm-123',
                environment='sandbox',
                scopes=None,
                connected_by_user_id=uuid4(),
                connected_at=now,
                updated_at=now,
                access_token_expires_at=now,
                refresh_token_expires_at=None,
                disconnected_at=None,
                is_active=True,
            )
        ),
    )

    snapshot = service.get_monitor_snapshot()

    assert snapshot['scheduler']['enabled'] is True
    vendor_entity = next(
        entity for entity in snapshot['entities'] if entity['entity_key'] == 'vendors'
    )
    worker_entity = next(
        entity for entity in snapshot['entities'] if entity['entity_key'] == 'workers'
    )
    assert vendor_entity['label'] == 'Vendors'
    assert worker_entity['label'] == 'Workers'
    assert worker_entity['scheduled'] is False
    assert vendor_entity['last_status'] == QuickbooksSyncStatus.SUCCESS
    assert vendor_entity['latest_run']['records_upserted'] == 7
    assert vendor_entity['recent_runs'][0]['trigger_source'] == QuickbooksSyncTriggerSource.SCHEDULED

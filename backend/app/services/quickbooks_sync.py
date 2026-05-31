from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Callable
from uuid import uuid4

from sqlalchemy.orm import Session

from app.models.enums import QuickbooksSyncStatus, QuickbooksSyncTriggerSource
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.services.quickbooks_client import QuickbooksClient


@dataclass(slots=True)
class QuickbooksSyncCounts:
    fetched: int = 0
    inserted: int = 0
    updated: int = 0
    deleted: int = 0


@dataclass(slots=True)
class QuickbooksSyncResult:
    sync_run_id: str
    realm_id: str
    entity_name: str
    trigger_source: QuickbooksSyncTriggerSource
    status: QuickbooksSyncStatus
    started_at: datetime
    finished_at: datetime
    records_fetched: int
    records_inserted: int
    records_updated: int
    records_deleted: int


class QuickbooksSyncRunner:
    def __init__(self, *, db: Session, quickbooks_client: QuickbooksClient) -> None:
        self._db = db
        self._quickbooks_client = quickbooks_client

    def run(
        self,
        *,
        entity_name: str,
        trigger_source: QuickbooksSyncTriggerSource,
        operation: Callable[[], QuickbooksSyncCounts],
        cdc_synced_at: datetime | None = None,
    ) -> QuickbooksSyncResult:
        connection = self._quickbooks_client.get_active_connection()
        qb_environment = getattr(connection, "environment", None) or "sandbox"
        started_at = datetime.now(UTC)
        sync_run = QuickbooksSyncRun(
            sync_run_id=uuid4(),
            realm_id=connection.realm_id,
            qb_environment=qb_environment,
            entity_name=entity_name,
            trigger_source=trigger_source,
            status=QuickbooksSyncStatus.RUNNING,
            started_at=started_at,
        )
        sync_state = self._get_or_create_sync_state(
            realm_id=connection.realm_id,
            entity_name=entity_name,
        )
        sync_state.qb_environment = qb_environment
        sync_state.last_started_at = started_at
        sync_state.last_status = QuickbooksSyncStatus.RUNNING
        sync_state.last_error = None
        sync_state.last_run_id = sync_run.sync_run_id

        self._db.add(sync_run)
        self._db.add(sync_state)
        self._db.commit()

        try:
            counts = operation()
            finished_at = datetime.now(UTC)
            sync_run.status = QuickbooksSyncStatus.SUCCESS
            sync_run.finished_at = finished_at
            sync_run.records_fetched = counts.fetched
            sync_run.records_upserted = counts.inserted + counts.updated
            sync_run.records_deleted = counts.deleted
            sync_state.last_status = QuickbooksSyncStatus.SUCCESS
            sync_state.last_successful_sync_at = finished_at
            sync_state.last_error = None
            if cdc_synced_at is not None:
                sync_state.last_cdc_synced_at = cdc_synced_at
            self._db.add(sync_run)
            self._db.add(sync_state)
            self._db.commit()
        except Exception as exc:
            self._db.rollback()
            finished_at = datetime.now(UTC)
            sync_run.status = QuickbooksSyncStatus.FAILED
            sync_run.finished_at = finished_at
            sync_run.error = str(exc)
            sync_state.last_status = QuickbooksSyncStatus.FAILED
            sync_state.last_error = str(exc)
            sync_state.last_run_id = sync_run.sync_run_id
            self._db.add(sync_run)
            self._db.add(sync_state)
            self._db.commit()
            raise

        return QuickbooksSyncResult(
            sync_run_id=str(sync_run.sync_run_id),
            realm_id=connection.realm_id,
            entity_name=entity_name,
            trigger_source=trigger_source,
            status=QuickbooksSyncStatus.SUCCESS,
            started_at=started_at,
            finished_at=finished_at,
            records_fetched=counts.fetched,
            records_inserted=counts.inserted,
            records_updated=counts.updated,
            records_deleted=counts.deleted,
        )

    def _get_or_create_sync_state(
        self,
        *,
        realm_id: str,
        entity_name: str,
    ) -> QuickbooksSyncState:
        sync_state = (
            self._db.query(QuickbooksSyncState)
            .filter(
                QuickbooksSyncState.realm_id == realm_id,
                QuickbooksSyncState.entity_name == entity_name,
            )
            .first()
        )
        if sync_state is not None:
            return sync_state

        return QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id=realm_id,
            entity_name=entity_name,
            qb_environment=None,
            last_status=QuickbooksSyncStatus.IDLE,
        )

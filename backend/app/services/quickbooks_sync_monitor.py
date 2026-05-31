from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.integrations.quickbooks.services import QuickbooksIntegrationService
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.services.quickbooks_hourly_sync import QuickbooksHourlySyncService


class QuickbooksSyncMonitorService:
    ENTITY_LABELS = {
        "purchase_orders": ("PurchaseOrder", "POs"),
        "vendors": ("Vendor", "Vendors"),
        "workers": ("Item", "Workers"),
        "bills": ("Bill", "Bills"),
    }
    ENTITY_ORDER = ("vendors", "workers", "purchase_orders", "bills")

    def __init__(
        self,
        *,
        db: Session,
        settings: Settings,
        integration_service: QuickbooksIntegrationService,
        hourly_sync_service: QuickbooksHourlySyncService | None = None,
    ) -> None:
        self._db = db
        self._settings = settings
        self._integration_service = integration_service
        self._hourly_sync_service = hourly_sync_service

    def get_monitor_snapshot(self) -> dict[str, object]:
        now = datetime.now().astimezone()
        connection = self._integration_service.get_connection_status(self._db)
        realm_id = connection.realm_id if connection is not None else None
        scheduler_configured = (
            self._settings.qb_hourly_sync_enabled
            and bool(self._settings.qb_hourly_sync_entities)
        )
        scheduler_running = (
            self._hourly_sync_service.is_running
            if self._hourly_sync_service is not None
            else scheduler_configured
        )
        scheduler_paused = (
            self._hourly_sync_service.is_paused
            if self._hourly_sync_service is not None
            else False
        )
        next_run_at = (
            self._compute_next_run(now, self._settings.qb_hourly_sync_minute)
            if scheduler_running
            else None
        )

        states_by_entity: dict[str, QuickbooksSyncState] = {}
        runs_by_entity: dict[str, list[QuickbooksSyncRun]] = {}
        if realm_id is not None:
            states = (
                self._db.query(QuickbooksSyncState)
                .filter(QuickbooksSyncState.realm_id == realm_id)
                .all()
            )
            states_by_entity = {state.entity_name: state for state in states}

            runs = (
                self._db.query(QuickbooksSyncRun)
                .filter(QuickbooksSyncRun.realm_id == realm_id)
                .order_by(desc(QuickbooksSyncRun.started_at))
                .all()
            )
            for run in runs:
                runs_by_entity.setdefault(run.entity_name, []).append(run)

        entities: list[dict[str, object]] = []
        for entity_key in self.ENTITY_ORDER:
            entity_name, label = self.ENTITY_LABELS[entity_key]
            state = states_by_entity.get(entity_name)
            recent_runs = runs_by_entity.get(entity_name, [])[:5]
            last_run = recent_runs[0] if recent_runs else None

            entities.append(
                {
                    "entity_key": entity_key,
                    "entity_name": entity_name,
                    "label": label,
                    "scheduled": entity_key in self._settings.qb_hourly_sync_entities,
                    "next_run_at": next_run_at,
                    "last_status": state.last_status if state is not None else None,
                    "last_started_at": state.last_started_at if state is not None else None,
                    "last_successful_sync_at": (
                        state.last_successful_sync_at if state is not None else None
                    ),
                    "last_error": state.last_error if state is not None else None,
                    "last_run_id": str(state.last_run_id) if state and state.last_run_id else None,
                    "latest_run": self._serialize_run(last_run),
                    "recent_runs": [self._serialize_run(run) for run in recent_runs],
                }
            )

        return {
            "server_time": now,
            "scheduler": {
                "enabled": self._settings.qb_hourly_sync_enabled,
                "paused": scheduler_paused,
                "running": scheduler_running,
                "can_start": scheduler_configured,
                "minute": self._settings.qb_hourly_sync_minute,
                "entities": self._settings.qb_hourly_sync_entities,
                "next_run_at": next_run_at,
            },
            "connection": connection,
            "entities": entities,
        }

    @staticmethod
    def _compute_next_run(now: datetime, minute: int) -> datetime:
        next_run = now.replace(minute=minute, second=0, microsecond=0)
        if next_run <= now:
            next_run += timedelta(hours=1)
        return next_run

    @staticmethod
    def _serialize_run(run: QuickbooksSyncRun | None) -> dict[str, object] | None:
        if run is None:
            return None

        duration_seconds: float | None = None
        if run.finished_at is not None:
            duration_seconds = max((run.finished_at - run.started_at).total_seconds(), 0.0)

        return {
            "sync_run_id": str(run.sync_run_id),
            "entity_name": run.entity_name,
            "trigger_source": run.trigger_source,
            "status": run.status,
            "started_at": run.started_at,
            "finished_at": run.finished_at,
            "records_fetched": run.records_fetched,
            "records_upserted": run.records_upserted,
            "records_deleted": run.records_deleted,
            "error": run.error,
            "duration_seconds": duration_seconds,
        }

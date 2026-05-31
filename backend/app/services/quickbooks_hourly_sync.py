from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.models.enums import QuickbooksSyncTriggerSource
from app.models.quickbooks_scheduler_control import QuickbooksSchedulerControl
from app.services.quickbooks_bill_sync import QuickbooksBillSyncService
from app.services.quickbooks_client import QuickbooksClient
from app.services.quickbooks_oauth import QuickbooksOAuthService
from app.services.quickbooks_purchase_order_sync import QuickbooksPurchaseOrderSyncService
from app.services.quickbooks_sync import QuickbooksSyncRunner
from app.services.quickbooks_vendor_sync import QuickbooksVendorSyncService
from app.services.quickbooks_worker_sync import QuickbooksWorkerSyncService

logger = logging.getLogger(__name__)

SyncServiceFactory = Callable[[Session, QuickbooksClient], Any]


class QuickbooksHourlySyncService:
    SUPPORTED_ENTITIES = ("purchase_orders", "vendors", "workers", "bills")
    SCHEDULER_CONTROL_KEY = "hourly_sync"
    SCHEDULER_LOCK_KEY = 84027011
    SYNC_METHOD_BY_ENTITY = {
        "purchase_orders": "sync_purchase_orders",
        "vendors": "sync_vendors",
        "workers": "sync_workers",
        "bills": "sync_bills",
    }

    def __init__(
        self,
        *,
        settings: Settings,
        session_factory: sessionmaker,
        oauth_service: QuickbooksOAuthService,
        sync_service_factories: dict[str, SyncServiceFactory] | None = None,
    ) -> None:
        self._settings = settings
        self._session_factory = session_factory
        self._oauth_service = oauth_service
        self._sync_service_factories = sync_service_factories or {
            "purchase_orders": self._build_purchase_order_sync_service,
            "vendors": self._build_vendor_sync_service,
            "workers": self._build_worker_sync_service,
            "bills": self._build_bill_sync_service,
        }
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()
        self._next_run_at: datetime | None = None

    @property
    def is_enabled_by_config(self) -> bool:
        return self._settings.qb_hourly_sync_enabled

    @property
    def is_configured(self) -> bool:
        return (
            self._settings.qb_hourly_sync_enabled
            and bool(self._settings.qb_hourly_sync_entities)
        )

    @property
    def minute(self) -> int:
        return self._settings.qb_hourly_sync_minute

    @property
    def entities(self) -> list[str]:
        return list(self._settings.qb_hourly_sync_entities)

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    @property
    def is_paused(self) -> bool:
        try:
            with self._session_factory() as db:
                control = db.get(
                    QuickbooksSchedulerControl,
                    self.SCHEDULER_CONTROL_KEY,
                )
                return bool(control and control.paused)
        except SQLAlchemyError:
            logger.exception("Failed to read QuickBooks scheduler pause state.")
            return False

    @property
    def next_run_at(self) -> datetime | None:
        if not self.is_running:
            return None

        if self._next_run_at is not None:
            return self._next_run_at

        now = datetime.now().astimezone()
        return self._compute_next_run(
            now=now,
            minute=self._settings.qb_hourly_sync_minute,
        )

    async def start(self, *, reset_interval: bool = False) -> None:
        if not self.is_configured:
            logger.info("QuickBooks hourly sync is disabled.")
            return
        if self.is_paused:
            logger.info("QuickBooks hourly sync is paused.")
            return
        if self._task is not None:
            if not self._task.done():
                return
            self._task = None

        logger.info(
            "Starting QuickBooks hourly sync scheduler for entities=%s at minute=%s.",
            ",".join(self._settings.qb_hourly_sync_entities),
            self._settings.qb_hourly_sync_minute,
        )
        self._stop_event = asyncio.Event()
        self._next_run_at = (
            datetime.now().astimezone() + timedelta(hours=1)
            if reset_interval
            else None
        )
        self._task = asyncio.create_task(self._run_forever())

    async def stop(self) -> None:
        if self._task is None:
            return
        self._stop_event.set()
        self._task.cancel()
        try:
            await self._task
        except asyncio.CancelledError:
            pass
        finally:
            self._task = None
            self._stop_event = asyncio.Event()
            self._next_run_at = None

    async def pause(self) -> None:
        self._set_paused(True)
        await self.stop()

    async def resume(self, *, reset_interval: bool = False) -> None:
        self._set_paused(False)
        await self.start(reset_interval=reset_interval)

    async def _run_forever(self) -> None:
        while not self._stop_event.is_set():
            now = datetime.now().astimezone()
            next_run_at = self._next_run_at or self._compute_next_run(
                now=now,
                minute=self._settings.qb_hourly_sync_minute,
            )
            delay_seconds = max((next_run_at - now).total_seconds(), 0.0)
            logger.info("Next QuickBooks hourly sync scheduled in %.0f seconds.", delay_seconds)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=delay_seconds)
                return
            except asyncio.TimeoutError:
                await asyncio.to_thread(self.run_once)
                if self._next_run_at is not None:
                    self._next_run_at = self._next_run_at + timedelta(hours=1)
                    while self._next_run_at <= datetime.now().astimezone():
                        self._next_run_at = self._next_run_at + timedelta(hours=1)

    def run_once(self) -> None:
        lock_session = self._acquire_scheduler_lock()
        if lock_session is False:
            logger.info("Skipping QuickBooks hourly sync because another process holds the scheduler lock.")
            return

        try:
            for entity_name in self._settings.qb_hourly_sync_entities:
                self._run_entity_sync(entity_name)
        finally:
            if isinstance(lock_session, Session):
                self._release_scheduler_lock(lock_session)
                lock_session.close()

    def _set_paused(self, paused: bool) -> None:
        with self._session_factory() as db:
            control = db.get(
                QuickbooksSchedulerControl,
                self.SCHEDULER_CONTROL_KEY,
            )
            if control is None:
                control = QuickbooksSchedulerControl(
                    scheduler_key=self.SCHEDULER_CONTROL_KEY,
                )
                db.add(control)

            now = datetime.now().astimezone()
            control.paused = paused
            control.paused_at = now if paused else None
            control.updated_at = now
            db.commit()

    def _run_entity_sync(self, entity_name: str) -> None:
        sync_factory = self._sync_service_factories.get(entity_name)
        sync_method_name = self.SYNC_METHOD_BY_ENTITY.get(entity_name)
        if sync_factory is None or sync_method_name is None:
            logger.warning("Skipping unsupported QuickBooks hourly sync entity '%s'.", entity_name)
            return

        logger.info("Starting scheduled QuickBooks %s sync.", entity_name)
        try:
            with self._session_factory() as db:
                quickbooks_client = QuickbooksClient(
                    db=db,
                    oauth_service=self._oauth_service,
                )
                sync_service = sync_factory(db, quickbooks_client)
                result = getattr(sync_service, sync_method_name)(
                    trigger_source=QuickbooksSyncTriggerSource.SCHEDULED
                )
                logger.info(
                    "Completed scheduled QuickBooks %s sync: fetched=%s inserted=%s updated=%s deleted=%s status=%s.",
                    entity_name,
                    result.records_fetched,
                    result.records_inserted,
                    result.records_updated,
                    result.records_deleted,
                    result.status,
                )
        except Exception:
            logger.exception("Scheduled QuickBooks %s sync failed.", entity_name)

    @staticmethod
    def _seconds_until_next_run(*, now: datetime, minute: int) -> float:
        next_run = QuickbooksHourlySyncService._compute_next_run(
            now=now,
            minute=minute,
        )
        return max((next_run - now).total_seconds(), 0.0)

    @staticmethod
    def _compute_next_run(*, now: datetime, minute: int) -> datetime:
        next_run = now.replace(minute=minute, second=0, microsecond=0)
        if next_run <= now:
            next_run += timedelta(hours=1)
        return next_run

    def _acquire_scheduler_lock(self) -> Session | bool | None:
        lock_session = self._session_factory()
        bind = getattr(lock_session, "bind", None)
        dialect = getattr(bind, "dialect", None)
        dialect_name = getattr(dialect, "name", None)
        if dialect_name != "postgresql":
            lock_session.close()
            return None

        acquired = bool(
            lock_session.execute(
                text("SELECT pg_try_advisory_lock(:key)"),
                {"key": self.SCHEDULER_LOCK_KEY},
            ).scalar()
        )
        if acquired:
            return lock_session

        lock_session.close()
        return False

    def _release_scheduler_lock(self, lock_session: Session) -> None:
        try:
            lock_session.execute(
                text("SELECT pg_advisory_unlock(:key)"),
                {"key": self.SCHEDULER_LOCK_KEY},
            )
        except Exception:
            logger.exception("Failed to release QuickBooks hourly sync advisory lock.")

    @staticmethod
    def _build_vendor_sync_service(
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> QuickbooksVendorSyncService:
        return QuickbooksVendorSyncService(
            db=db,
            quickbooks_client=quickbooks_client,
            sync_runner=QuickbooksSyncRunner(db=db, quickbooks_client=quickbooks_client),
        )

    @staticmethod
    def _build_bill_sync_service(
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> QuickbooksBillSyncService:
        return QuickbooksBillSyncService(
            db=db,
            quickbooks_client=quickbooks_client,
            sync_runner=QuickbooksSyncRunner(db=db, quickbooks_client=quickbooks_client),
        )

    @staticmethod
    def _build_worker_sync_service(
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> QuickbooksWorkerSyncService:
        return QuickbooksWorkerSyncService(
            db=db,
            quickbooks_client=quickbooks_client,
            sync_runner=QuickbooksSyncRunner(db=db, quickbooks_client=quickbooks_client),
        )

    @staticmethod
    def _build_purchase_order_sync_service(
        db: Session,
        quickbooks_client: QuickbooksClient,
    ) -> QuickbooksPurchaseOrderSyncService:
        return QuickbooksPurchaseOrderSyncService(
            db=db,
            quickbooks_client=quickbooks_client,
            sync_runner=QuickbooksSyncRunner(db=db, quickbooks_client=quickbooks_client),
        )

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.services.email_delivery import VendorTicketStatusEmailSender, build_email_delivery_client
from app.services.storage import AzureBlobStorageService
from app.services.ticketing import TicketingService

logger = logging.getLogger(__name__)


class TicketAutoCloseSchedulerService:
    SCHEDULER_LOCK_KEY = 84027012
    TICKET_STATUS_NOTIFICATION_TYPE = "TICKET_STATUS_CHANGED"

    def __init__(
        self,
        *,
        settings: Settings,
        session_factory: sessionmaker,
    ) -> None:
        self._settings = settings
        self._session_factory = session_factory
        self._email_sender = VendorTicketStatusEmailSender(
            client=build_email_delivery_client(settings=settings),
            settings=settings,
        )
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    async def start(self) -> None:
        if not self._settings.ticket_auto_close_enabled:
            logger.info("Ticket auto-close scheduler is disabled.")
            return
        if self._task is not None:
            return

        logger.info(
            "Starting ticket auto-close scheduler at %02d:%02d.",
            self._settings.ticket_auto_close_hour,
            self._settings.ticket_auto_close_minute,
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

    async def _run_forever(self) -> None:
        while not self._stop_event.is_set():
            delay_seconds = self._seconds_until_next_run(
                now=datetime.now().astimezone(),
                hour=self._settings.ticket_auto_close_hour,
                minute=self._settings.ticket_auto_close_minute,
            )
            logger.info("Next ticket auto-close check scheduled in %.0f seconds.", delay_seconds)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=delay_seconds)
                return
            except asyncio.TimeoutError:
                await asyncio.to_thread(self.run_once)

    def run_once(self) -> None:
        lock_session = self._acquire_scheduler_lock()
        if lock_session is False:
            logger.info("Skipping ticket auto-close check because another process holds the scheduler lock.")
            return

        try:
            with self._session_factory() as db:
                ticketing_service = TicketingService(
                    db=db,
                    storage_service=AzureBlobStorageService(settings=self._settings),
                    email_sender=self._email_sender,
                )
                outcome = ticketing_service.auto_close_stale_tickets()
                logger.info(
                    "Ticket auto-close check complete: warnings=%d closed=%d.",
                    outcome["warning_count"],
                    outcome["closed_count"],
                )
        except Exception:
            logger.exception("Scheduled ticket auto-close check failed.")
        finally:
            if isinstance(lock_session, Session):
                self._release_scheduler_lock(lock_session)
                lock_session.close()

    @staticmethod
    def _seconds_until_next_run(*, now: datetime, hour: int, minute: int) -> float:
        next_run = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if next_run <= now:
            next_run += timedelta(days=1)
        return max((next_run - now).total_seconds(), 0.0)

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
            logger.exception("Failed to release ticket auto-close advisory lock.")

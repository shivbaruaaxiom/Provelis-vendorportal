from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.services.email_delivery import ComplianceExpiryEmailSender, build_email_delivery_client
from app.services.vendor_compliance_documents import VendorComplianceDocumentService

logger = logging.getLogger(__name__)


class ComplianceExpirySchedulerService:
    SCHEDULER_LOCK_KEY = 84027013

    def __init__(
        self,
        *,
        settings: Settings,
        session_factory: sessionmaker,
    ) -> None:
        self._settings = settings
        self._session_factory = session_factory
        self._email_sender = ComplianceExpiryEmailSender(
            client=build_email_delivery_client(settings=settings),
            settings=settings,
        )
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    async def start(self) -> None:
        if not self._settings.compliance_expiry_alert_enabled:
            logger.info("Compliance expiry alert scheduler is disabled.")
            return
        if self._task is not None:
            return

        logger.info(
            "Starting compliance expiry alert scheduler at %02d:%02d.",
            self._settings.compliance_expiry_alert_hour,
            self._settings.compliance_expiry_alert_minute,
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
                hour=self._settings.compliance_expiry_alert_hour,
                minute=self._settings.compliance_expiry_alert_minute,
            )
            logger.info("Next compliance expiry check scheduled in %.0f seconds.", delay_seconds)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=delay_seconds)
                return
            except asyncio.TimeoutError:
                await asyncio.to_thread(self.run_once)

    def run_once(self) -> None:
        lock_session = self._acquire_scheduler_lock()
        if lock_session is False:
            logger.info(
                "Skipping compliance expiry check because another process holds the scheduler lock."
            )
            return

        try:
            with self._session_factory() as db:
                service = VendorComplianceDocumentService(db=db)
                outcome = service.process_compliance_expiry_alerts(
                    now=datetime.now().astimezone(),
                    thresholds_days=self._settings.compliance_expiry_alert_thresholds_days,
                    email_sender=self._email_sender,
                    from_address=self._settings.password_reset_email_from_address,
                    from_name=self._settings.password_reset_email_from_name,
                )
                logger.info(
                    "Compliance expiry check complete: expiring=%d expired=%d.",
                    outcome["expiring_count"],
                    outcome["expired_count"],
                )
        except Exception:
            logger.exception("Scheduled compliance expiry check failed.")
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
            logger.exception("Failed to release compliance expiry advisory lock.")

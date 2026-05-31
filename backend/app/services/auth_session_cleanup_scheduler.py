from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.services.auth_sessions import AuthSessionService

logger = logging.getLogger(__name__)


class AuthSessionCleanupSchedulerService:
    SCHEDULER_LOCK_KEY = 84027013

    def __init__(
        self,
        *,
        settings: Settings,
        session_factory: sessionmaker,
    ) -> None:
        self._settings = settings
        self._session_factory = session_factory
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    async def start(self) -> None:
        if not self._settings.auth_session_cleanup_enabled:
            logger.info("Auth session cleanup scheduler is disabled.")
            return
        if self._task is not None:
            return

        logger.info(
            "Starting auth session cleanup scheduler at %02d:%02d with retention=%d days.",
            self._settings.auth_session_cleanup_hour,
            self._settings.auth_session_cleanup_minute,
            self._settings.auth_session_retention_days,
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
                hour=self._settings.auth_session_cleanup_hour,
                minute=self._settings.auth_session_cleanup_minute,
            )
            logger.info("Next auth session cleanup scheduled in %.0f seconds.", delay_seconds)
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=delay_seconds)
                return
            except asyncio.TimeoutError:
                await asyncio.to_thread(self.run_once)

    def run_once(self) -> None:
        lock_session = self._acquire_scheduler_lock()
        if lock_session is False:
            logger.info(
                "Skipping auth session cleanup because another process holds the scheduler lock."
            )
            return

        try:
            with self._session_factory() as db:
                cutoff = datetime.now(UTC) - timedelta(
                    days=self._settings.auth_session_retention_days
                )
                deleted_count = AuthSessionService(db=db).delete_inactive_sessions(
                    cutoff=cutoff
                )
                logger.info(
                    "Auth session cleanup complete: deleted=%d retention_days=%d.",
                    deleted_count,
                    self._settings.auth_session_retention_days,
                )
        except Exception:
            logger.exception("Scheduled auth session cleanup failed.")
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
            logger.exception("Failed to release auth session cleanup advisory lock.")

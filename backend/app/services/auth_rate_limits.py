from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.models.auth_rate_limit import AuthRateLimit


@dataclass(frozen=True, slots=True)
class AuthRateLimitPolicy:
    max_attempts: int
    window: timedelta
    block_duration: timedelta
    blocked_message: str


@dataclass(frozen=True, slots=True)
class AuthRateLimitTarget:
    scope_type: str
    scope_value: str
    policy: AuthRateLimitPolicy


class AuthRateLimitExceededError(Exception):
    def __init__(self, detail: str, *, retry_after_seconds: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.retry_after_seconds = retry_after_seconds


class AuthRateLimitService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    def ensure_allowed(self, *, action: str, targets: list[AuthRateLimitTarget]) -> None:
        now = datetime.now(UTC)
        blocked_error: AuthRateLimitExceededError | None = None
        did_change = False

        for target in self._iter_targets(targets):
            record = self._get_record(
                action=action,
                scope_type=target.scope_type,
                scope_value=target.scope_value,
            )
            if record is None:
                continue

            if self._normalize_record(record=record, policy=target.policy, now=now):
                did_change = True

            if record.blocked_until and record.blocked_until > now:
                retry_after_seconds = max(
                    1,
                    int((record.blocked_until - now).total_seconds()),
                )
                candidate_error = AuthRateLimitExceededError(
                    target.policy.blocked_message,
                    retry_after_seconds=retry_after_seconds,
                )
                if (
                    blocked_error is None
                    or candidate_error.retry_after_seconds > blocked_error.retry_after_seconds
                ):
                    blocked_error = candidate_error

        if did_change:
            self._db.commit()

        if blocked_error is not None:
            raise blocked_error

    def register_failure(self, *, action: str, targets: list[AuthRateLimitTarget]) -> None:
        now = datetime.now(UTC)

        for target in self._iter_targets(targets):
            record = self._get_record(
                action=action,
                scope_type=target.scope_type,
                scope_value=target.scope_value,
            )
            if record is None:
                record = AuthRateLimit(
                    action=action,
                    scope_type=target.scope_type,
                    scope_value=target.scope_value,
                    attempt_count=0,
                    window_started_at=now,
                )
                self._db.add(record)

            self._normalize_record(record=record, policy=target.policy, now=now)
            record.attempt_count += 1
            if record.attempt_count >= target.policy.max_attempts:
                record.blocked_until = now + target.policy.block_duration

            self._db.add(record)

        self._db.commit()

    def record_attempt(self, *, action: str, targets: list[AuthRateLimitTarget]) -> None:
        self.register_failure(action=action, targets=targets)

    def clear(self, *, action: str, targets: list[AuthRateLimitTarget]) -> None:
        did_delete = False
        for target in self._iter_targets(targets):
            record = self._get_record(
                action=action,
                scope_type=target.scope_type,
                scope_value=target.scope_value,
            )
            if record is None:
                continue
            self._db.delete(record)
            did_delete = True

        if did_delete:
            self._db.commit()

    def _get_record(self, *, action: str, scope_type: str, scope_value: str) -> AuthRateLimit | None:
        return (
            self._db.query(AuthRateLimit)
            .filter(
                AuthRateLimit.action == action,
                AuthRateLimit.scope_type == scope_type,
                AuthRateLimit.scope_value == scope_value,
            )
            .first()
        )

    @staticmethod
    def _iter_targets(targets: list[AuthRateLimitTarget]) -> list[AuthRateLimitTarget]:
        return [target for target in targets if target.scope_value.strip()]

    @staticmethod
    def _normalize_record(
        *,
        record: AuthRateLimit,
        policy: AuthRateLimitPolicy,
        now: datetime,
    ) -> bool:
        if record.blocked_until is not None and record.blocked_until <= now:
            record.attempt_count = 0
            record.window_started_at = now
            record.blocked_until = None
            return True

        if record.window_started_at + policy.window <= now:
            record.attempt_count = 0
            record.window_started_at = now
            record.blocked_until = None
            return True

        return False

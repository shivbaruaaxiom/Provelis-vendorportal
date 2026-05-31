from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.models.auth_session import AuthSession


class AuthSessionError(Exception):
    pass


class AuthSessionService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    def create_session(
        self,
        *,
        session_id: UUID,
        user_type: str,
        issued_at: datetime,
        expires_at: datetime,
        internal_user_id: UUID | None = None,
        vendor_user_id: UUID | None = None,
        commit: bool = True,
    ) -> AuthSession:
        session = AuthSession(
            auth_session_id=session_id,
            user_type=user_type,
            internal_user_id=internal_user_id,
            vendor_user_id=vendor_user_id,
            issued_at=issued_at,
            expires_at=expires_at,
        )
        self._db.add(session)
        if commit:
            self._db.commit()
        return session

    def validate_token_payload(self, payload: dict[str, object]) -> AuthSession:
        session_id_raw = payload.get("jti")
        if not session_id_raw:
            raise AuthSessionError("Authentication session is missing.")

        try:
            session_id = UUID(str(session_id_raw))
        except (TypeError, ValueError) as exc:
            raise AuthSessionError("Authentication session is invalid.") from exc

        session = self._db.get(AuthSession, session_id)
        if session is None:
            raise AuthSessionError("Authentication session is invalid.")

        now = datetime.now(UTC)
        if session.revoked_at is not None:
            raise AuthSessionError("Authentication session has been revoked.")
        if session.expires_at <= now:
            raise AuthSessionError("Authentication session has expired.")

        exp = payload.get("exp")
        if not isinstance(exp, int):
            raise AuthSessionError("Authentication session is invalid.")
        if int(session.expires_at.timestamp()) != exp:
            raise AuthSessionError("Authentication session does not match token expiry.")

        user_type = payload.get("user_type")
        user_id = str(payload.get("user_id", ""))
        if session.user_type != user_type:
            raise AuthSessionError("Authentication session does not match token subject.")

        if user_type == "internal":
            if session.internal_user_id is None or str(session.internal_user_id) != user_id:
                raise AuthSessionError("Authentication session does not match token subject.")
        elif user_type == "vendor":
            if session.vendor_user_id is None or str(session.vendor_user_id) != user_id:
                raise AuthSessionError("Authentication session does not match token subject.")
        else:
            raise AuthSessionError("Authentication session does not match token subject.")

        return session

    def validate_session_active(
        self,
        *,
        session_jti: object,
        user_type: object,
        user_id: object,
    ) -> AuthSession:
        """Verify a session row exists, is not revoked, and is not expired.

        Unlike :meth:`validate_token_payload`, this does **not** require the
        caller's token ``exp`` to equal the session's expiry — useful when the
        caller is a short-lived derived token (e.g. a WebSocket ticket) whose
        own expiry is independent of the parent session.
        """
        if not session_jti:
            raise AuthSessionError("Authentication session is missing.")
        try:
            session_id = UUID(str(session_jti))
        except (TypeError, ValueError) as exc:
            raise AuthSessionError("Authentication session is invalid.") from exc

        session = self._db.get(AuthSession, session_id)
        if session is None:
            raise AuthSessionError("Authentication session is invalid.")

        now = datetime.now(UTC)
        if session.revoked_at is not None:
            raise AuthSessionError("Authentication session has been revoked.")
        if session.expires_at <= now:
            raise AuthSessionError("Authentication session has expired.")

        if session.user_type != user_type:
            raise AuthSessionError("Authentication session does not match token subject.")

        expected_user_id = str(user_id or "")
        if user_type == "internal":
            if session.internal_user_id is None or str(session.internal_user_id) != expected_user_id:
                raise AuthSessionError("Authentication session does not match token subject.")
        elif user_type == "vendor":
            if session.vendor_user_id is None or str(session.vendor_user_id) != expected_user_id:
                raise AuthSessionError("Authentication session does not match token subject.")
        else:
            raise AuthSessionError("Authentication session does not match token subject.")

        return session

    def revoke_session(
        self,
        *,
        session_id: UUID,
        revoked_at: datetime | None = None,
        commit: bool = True,
    ) -> bool:
        session = self._db.get(AuthSession, session_id)
        if session is None or session.revoked_at is not None:
            return False

        session.revoked_at = revoked_at or datetime.now(UTC)
        self._db.add(session)
        if commit:
            self._db.commit()
        return True

    def revoke_token_payload(
        self,
        payload: dict[str, object],
        *,
        revoked_at: datetime | None = None,
        commit: bool = True,
    ) -> bool:
        session_id_raw = payload.get("jti")
        if not session_id_raw:
            return False

        try:
            session_id = UUID(str(session_id_raw))
        except (TypeError, ValueError):
            return False

        return self.revoke_session(
            session_id=session_id,
            revoked_at=revoked_at,
            commit=commit,
        )

    def revoke_user_sessions(
        self,
        *,
        user_type: str,
        user_id: UUID,
        revoked_at: datetime | None = None,
        commit: bool = True,
    ) -> int:
        now = revoked_at or datetime.now(UTC)
        query = self._db.query(AuthSession).filter(
            AuthSession.user_type == user_type,
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
        )
        if user_type == "internal":
            query = query.filter(AuthSession.internal_user_id == user_id)
        elif user_type == "vendor":
            query = query.filter(AuthSession.vendor_user_id == user_id)
        else:
            raise AuthSessionError("Unsupported auth session user type.")

        sessions = query.all()
        for session in sessions:
            session.revoked_at = now
            self._db.add(session)

        if sessions and commit:
            self._db.commit()

        return len(sessions)

    def delete_inactive_sessions(
        self,
        *,
        cutoff: datetime,
        commit: bool = True,
    ) -> int:
        deleted_count = (
            self._db.query(AuthSession)
            .filter(
                sa.or_(
                    AuthSession.expires_at <= cutoff,
                    sa.and_(
                        AuthSession.revoked_at.is_not(None),
                        AuthSession.revoked_at <= cutoff,
                    ),
                )
            )
            .delete(synchronize_session=False)
        )
        if deleted_count and commit:
            self._db.commit()
        return deleted_count

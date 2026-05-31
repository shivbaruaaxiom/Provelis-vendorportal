from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import secrets
from typing import Literal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.security import get_password_hash
from app.models.enums import VendorStatus
from app.models.internal_user import InternalUser
from app.models.password_reset_request import PasswordResetRequest
from app.models.vendor_user import VendorUser
from app.services.auth_sessions import AuthSessionService
from app.services.email_delivery import (
    EmailDeliveryResult,
    PasswordResetEmailMessage,
    PasswordResetEmailSender,
)

PasswordResetUserType = Literal["internal", "vendor"]


@dataclass(slots=True)
class PasswordResetTarget:
    user_type: PasswordResetUserType
    user_id: UUID
    email: str
    full_name: str


@dataclass(slots=True)
class PasswordResetDispatchResult:
    email: str
    expires_in_seconds: int
    delivery: EmailDeliveryResult


@dataclass(slots=True)
class PasswordResetVerificationResult:
    reset_token: str
    expires_in_seconds: int


class PasswordResetServiceError(Exception):
    def __init__(self, detail: str, *, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class PasswordResetService:
    def __init__(
        self,
        *,
        db: Session,
        settings: Settings,
        email_sender: PasswordResetEmailSender,
        auth_session_service: AuthSessionService,
    ) -> None:
        self._db = db
        self._settings = settings
        self._email_sender = email_sender
        self._auth_session_service = auth_session_service

    def request_password_reset(self, *, email: str) -> PasswordResetDispatchResult:
        normalized_email = email.strip().lower()
        target = self._get_target_by_email(normalized_email)
        now = datetime.now(UTC)

        for active_request in self._get_open_requests(target=target):
            active_request.invalidated_at = now
            self._db.add(active_request)

        otp_code = self._generate_otp_code()
        request_record = PasswordResetRequest(
            user_type=target.user_type,
            internal_user_id=target.user_id if target.user_type == "internal" else None,
            vendor_user_id=target.user_id if target.user_type == "vendor" else None,
            email=target.email,
            otp_code_hash=self._hash_secret(otp_code),
            otp_expires_at=now
            + timedelta(minutes=self._settings.password_reset_otp_expire_minutes),
            otp_sent_at=now,
            verification_attempt_count=0,
        )
        self._db.add(request_record)
        self._db.commit()
        self._db.refresh(request_record)

        try:
            delivery = self._email_sender.send_password_reset_otp(
                PasswordResetEmailMessage(
                    recipient_email=target.email,
                    recipient_name=target.full_name,
                    otp_code=otp_code,
                    expires_in_minutes=self._settings.password_reset_otp_expire_minutes,
                    from_address=self._settings.password_reset_email_from_address,
                    from_name=self._settings.password_reset_email_from_name,
                )
            )
        except Exception as exc:
            request_record.invalidated_at = datetime.now(UTC)
            self._db.add(request_record)
            self._db.commit()
            raise PasswordResetServiceError(
                "Password reset email could not be sent right now.",
                status_code=502,
            ) from exc

        return PasswordResetDispatchResult(
            email=target.email,
            expires_in_seconds=self._settings.password_reset_otp_expire_minutes * 60,
            delivery=delivery,
        )

    def verify_otp(self, *, email: str, otp: str) -> PasswordResetVerificationResult:
        normalized_email = email.strip().lower()
        _target = self._get_target_by_email(normalized_email)
        request_record = self._get_latest_pending_request(normalized_email)
        now = datetime.now(UTC)

        if request_record is None:
            raise PasswordResetServiceError(
                "Request a new verification code to continue.",
                status_code=404,
            )

        if request_record.invalidated_at is not None or request_record.used_at is not None:
            raise PasswordResetServiceError(
                "Request a new verification code to continue.",
                status_code=400,
            )

        if request_record.otp_expires_at <= now:
            request_record.invalidated_at = now
            self._db.add(request_record)
            self._db.commit()
            raise PasswordResetServiceError(
                "This verification code has expired. Request a new one.",
                status_code=400,
            )

        if request_record.verification_attempt_count >= self._settings.password_reset_max_attempts:
            request_record.invalidated_at = now
            self._db.add(request_record)
            self._db.commit()
            raise PasswordResetServiceError(
                "Too many invalid verification attempts. Request a new code.",
                status_code=400,
            )

        expected_hash = self._hash_secret(otp.strip())
        if not hmac.compare_digest(expected_hash, request_record.otp_code_hash):
            request_record.verification_attempt_count += 1
            if (
                request_record.verification_attempt_count
                >= self._settings.password_reset_max_attempts
            ):
                request_record.invalidated_at = now
            self._db.add(request_record)
            self._db.commit()
            if request_record.invalidated_at is not None:
                raise PasswordResetServiceError(
                    "Too many invalid verification attempts. Request a new code.",
                    status_code=400,
                )
            raise PasswordResetServiceError(
                "Invalid verification code.",
                status_code=400,
            )

        reset_token = secrets.token_urlsafe(32)
        request_record.otp_verified_at = now
        request_record.reset_token_hash = self._hash_secret(reset_token)
        request_record.reset_token_expires_at = now + timedelta(
            minutes=self._settings.password_reset_token_expire_minutes
        )
        self._db.add(request_record)
        self._db.commit()

        return PasswordResetVerificationResult(
            reset_token=reset_token,
            expires_in_seconds=self._settings.password_reset_token_expire_minutes * 60,
        )

    def reset_password(self, *, reset_token: str, password: str) -> None:
        request_record = self._get_request_by_reset_token(reset_token.strip())
        if request_record is None:
            raise PasswordResetServiceError(
                "Invalid or expired password reset session.",
                status_code=404,
            )

        now = datetime.now(UTC)
        if request_record.invalidated_at is not None or request_record.used_at is not None:
            raise PasswordResetServiceError(
                "Invalid or expired password reset session.",
                status_code=400,
            )
        if request_record.otp_verified_at is None:
            raise PasswordResetServiceError(
                "Verify the email code before setting a new password.",
                status_code=400,
            )
        if (
            request_record.reset_token_expires_at is None
            or request_record.reset_token_expires_at <= now
        ):
            request_record.invalidated_at = now
            self._db.add(request_record)
            self._db.commit()
            raise PasswordResetServiceError(
                "Your password reset session has expired. Start again.",
                status_code=400,
            )

        user = self._get_user_for_request(request_record)
        if user is None:
            raise PasswordResetServiceError(
                "The account for this reset request is no longer available.",
                status_code=404,
            )

        user.password_hash = get_password_hash(password)
        request_record.used_at = now
        request_record.reset_token_expires_at = now
        self._auth_session_service.revoke_user_sessions(
            user_type=request_record.user_type,
            user_id=user.internal_user_id
            if request_record.user_type == "internal"
            else user.user_id,
            revoked_at=now,
            commit=False,
        )
        self._db.add(user)
        self._db.add(request_record)
        self._db.commit()

    def _get_target_by_email(self, email: str) -> PasswordResetTarget:
        internal_user = (
            self._db.query(InternalUser)
            .filter(sa.func.lower(InternalUser.email) == email)
            .first()
        )
        if internal_user is not None and internal_user.is_active:
            return PasswordResetTarget(
                user_type="internal",
                user_id=internal_user.internal_user_id,
                email=internal_user.email,
                full_name=internal_user.full_name,
            )

        vendor_user = (
            self._db.query(VendorUser)
            .options(joinedload(VendorUser.vendor))
            .filter(sa.func.lower(VendorUser.email) == email)
            .first()
        )
        if (
            vendor_user is not None
            and vendor_user.is_active
            and vendor_user.vendor.status == VendorStatus.ACTIVE
        ):
            return PasswordResetTarget(
                user_type="vendor",
                user_id=vendor_user.user_id,
                email=vendor_user.email,
                full_name=vendor_user.full_name,
            )

        raise PasswordResetServiceError(
            "No active account was found for this email address.",
            status_code=404,
        )

    def _get_open_requests(
        self,
        *,
        target: PasswordResetTarget,
    ) -> list[PasswordResetRequest]:
        query = self._db.query(PasswordResetRequest).filter(
            PasswordResetRequest.email == target.email,
            PasswordResetRequest.used_at.is_(None),
            PasswordResetRequest.invalidated_at.is_(None),
        )
        if target.user_type == "internal":
            return query.filter(
                PasswordResetRequest.internal_user_id == target.user_id
            ).all()
        return query.filter(PasswordResetRequest.vendor_user_id == target.user_id).all()

    def _get_latest_pending_request(self, email: str) -> PasswordResetRequest | None:
        return (
            self._db.query(PasswordResetRequest)
            .filter(
                PasswordResetRequest.email == email,
                PasswordResetRequest.used_at.is_(None),
                PasswordResetRequest.invalidated_at.is_(None),
            )
            .order_by(PasswordResetRequest.created_at.desc())
            .first()
        )

    def _get_request_by_reset_token(
        self,
        reset_token: str,
    ) -> PasswordResetRequest | None:
        return (
            self._db.query(PasswordResetRequest)
            .filter(PasswordResetRequest.reset_token_hash == self._hash_secret(reset_token))
            .first()
        )

    def _get_user_for_request(
        self,
        request_record: PasswordResetRequest,
    ) -> InternalUser | VendorUser | None:
        if request_record.user_type == "internal" and request_record.internal_user_id is not None:
            user = self._db.get(InternalUser, request_record.internal_user_id)
            if user is None or not user.is_active:
                return None
            return user

        if request_record.vendor_user_id is None:
            return None

        user = (
            self._db.query(VendorUser)
            .options(joinedload(VendorUser.vendor))
            .filter(VendorUser.user_id == request_record.vendor_user_id)
            .first()
        )
        if user is None or not user.is_active or user.vendor.status != VendorStatus.ACTIVE:
            return None
        return user

    def _generate_otp_code(self) -> str:
        length = max(5, min(self._settings.password_reset_otp_length, 6))
        min_value = 10 ** (length - 1)
        max_value = (10**length) - 1
        return str(secrets.randbelow(max_value - min_value + 1) + min_value)

    @staticmethod
    def _hash_secret(secret: str) -> str:
        return hashlib.sha256(secret.encode("utf-8")).hexdigest()

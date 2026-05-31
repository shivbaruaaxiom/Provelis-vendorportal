from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
import hashlib
import secrets
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.security import get_password_hash
from app.models.auth_session import AuthSession
from app.models.internal_user import InternalUser
from app.models.vendor import Vendor
from app.models.enums import VendorUserRole
from app.models.vendor_terms import VendorTerms
from app.models.vendor_user import VendorUser
from app.models.vendor_user_invite import VendorUserInvite
from app.models.worker import Worker
from app.services.email_delivery import (
    VendorInviteEmailMessage,
    VendorInviteEmailPreview,
    VendorInviteEmailSender,
)


@dataclass(slots=True)
class VendorListEntry:
    vendor_id: UUID
    qb_vendor_id: str | None
    qb_environment: str | None
    qb_realm_id: str | None
    vendor_name: str
    status: str
    payout_policy: str | None
    currency_code: str | None
    payment_terms_text: str | None
    qb_display_name: str | None
    qb_company_name: str | None
    qb_primary_email: str | None
    qb_primary_phone: str | None
    qb_active: bool | None
    user_count: int
    active_user_count: int
    created_at: datetime
    updated_at: datetime


@dataclass(slots=True)
class VendorInviteSummary:
    invite_id: UUID
    expires_at: datetime
    used_at: datetime | None
    revoked_at: datetime | None
    last_sent_at: datetime
    status: str


@dataclass(slots=True)
class VendorUserSummary:
    user_id: UUID
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    updated_at: datetime
    latest_invite: VendorInviteSummary | None


@dataclass(slots=True)
class VendorTermsSummary:
    vendor_terms_id: UUID
    source: str
    effective_from: str
    effective_to: str | None
    billing_frequency: str | None
    payment_terms_days: int | None
    payment_terms_text: str | None
    payment_release_basis: str | None
    contingent_on_client_payment: bool | None
    payout_policy: str | None
    currency_code: str | None
    payment_notes: str | None
    is_default: bool
    is_active: bool


@dataclass(slots=True)
class VendorWorkerSummary:
    worker_id: UUID
    external_worker_id: str | None
    display_name: str
    default_pay_rate: Decimal | None
    currency_code: str | None
    qb_item_id: str | None
    qb_item_name: str | None
    qb_environment: str | None
    qb_realm_id: str | None


@dataclass(slots=True)
class VendorDetailEntry(VendorListEntry):
    terms: list[VendorTermsSummary]
    users: list[VendorUserSummary]


class VendorManagementServiceError(Exception):
    def __init__(self, detail: str, *, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class VendorManagementService:
    def __init__(
        self,
        *,
        db: Session,
        settings: Settings,
        email_sender: VendorInviteEmailSender,
    ) -> None:
        self._db = db
        self._settings = settings
        self._email_sender = email_sender

    def list_vendors(self) -> list[VendorListEntry]:
        user_counts = (
            self._db.query(
                VendorUser.vendor_id.label("vendor_id"),
                sa.func.count(VendorUser.user_id).label("user_count"),
                sa.func.coalesce(
                    sa.func.sum(
                        sa.case(
                            (VendorUser.is_active.is_(True), 1),
                            else_=0,
                        )
                    ),
                    0,
                ).label("active_user_count"),
            )
            .group_by(VendorUser.vendor_id)
            .subquery()
        )

        rows = (
            self._db.query(
                Vendor.vendor_id,
                Vendor.qb_vendor_id,
                Vendor.qb_environment,
                Vendor.qb_realm_id,
                Vendor.vendor_name,
                Vendor.status,
                Vendor.payout_policy,
                Vendor.currency_code,
                Vendor.payment_terms_text,
                Vendor.qb_display_name,
                Vendor.qb_company_name,
                Vendor.qb_primary_email,
                Vendor.qb_primary_phone,
                Vendor.qb_active,
                Vendor.created_at,
                Vendor.updated_at,
                sa.func.coalesce(user_counts.c.user_count, 0).label("user_count"),
                sa.func.coalesce(user_counts.c.active_user_count, 0).label(
                    "active_user_count"
                ),
            )
            .outerjoin(user_counts, user_counts.c.vendor_id == Vendor.vendor_id)
            .order_by(Vendor.vendor_name.asc())
            .all()
        )

        return [
            VendorListEntry(
                vendor_id=row.vendor_id,
                qb_vendor_id=row.qb_vendor_id,
                qb_environment=row.qb_environment,
                qb_realm_id=row.qb_realm_id,
                vendor_name=row.vendor_name,
                status=row.status.value,
                payout_policy=row.payout_policy.value if row.payout_policy else None,
                currency_code=row.currency_code,
                payment_terms_text=row.payment_terms_text,
                qb_display_name=row.qb_display_name,
                qb_company_name=row.qb_company_name,
                qb_primary_email=row.qb_primary_email,
                qb_primary_phone=row.qb_primary_phone,
                qb_active=row.qb_active,
                user_count=int(row.user_count or 0),
                active_user_count=int(row.active_user_count or 0),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ]

    def get_vendor_detail(self, *, vendor_id: UUID) -> VendorDetailEntry:
        vendor = (
            self._db.query(Vendor)
            .options(
                joinedload(Vendor.users).joinedload(VendorUser.invites),
                joinedload(Vendor.terms),
            )
            .filter(Vendor.vendor_id == vendor_id)
            .first()
        )
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        users = sorted(vendor.users, key=lambda user: (user.full_name.lower(), user.email.lower()))

        return VendorDetailEntry(
            vendor_id=vendor.vendor_id,
            qb_vendor_id=vendor.qb_vendor_id,
            qb_environment=vendor.qb_environment,
            qb_realm_id=vendor.qb_realm_id,
            vendor_name=vendor.vendor_name,
            status=vendor.status.value,
            payout_policy=vendor.payout_policy.value if vendor.payout_policy else None,
            currency_code=vendor.currency_code,
            payment_terms_text=vendor.payment_terms_text,
            qb_display_name=vendor.qb_display_name,
            qb_company_name=vendor.qb_company_name,
            qb_primary_email=vendor.qb_primary_email,
            qb_primary_phone=vendor.qb_primary_phone,
            qb_active=vendor.qb_active,
            user_count=len(users),
            active_user_count=sum(1 for user in users if user.is_active),
            created_at=vendor.created_at,
            updated_at=vendor.updated_at,
            terms=[self._build_terms_summary(term) for term in vendor.terms],
            users=[self._build_user_summary(user) for user in users],
        )

    def list_vendor_workers(self, *, vendor_id: UUID) -> list[VendorWorkerSummary]:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        workers = (
            self._db.query(Worker)
            .filter(Worker.vendor_id == vendor_id)
            .order_by(Worker.display_name.asc())
            .all()
        )
        return [
            VendorWorkerSummary(
                worker_id=worker.worker_id,
                external_worker_id=worker.external_worker_id,
                display_name=worker.display_name,
                default_pay_rate=worker.default_pay_rate,
                currency_code=worker.currency_code,
                qb_item_id=worker.qb_item_id,
                qb_item_name=worker.qb_item_name,
                qb_environment=worker.qb_environment,
                qb_realm_id=worker.qb_realm_id,
            )
            for worker in workers
        ]

    def create_vendor_user(
        self,
        *,
        vendor_id: UUID,
        email: str,
        full_name: str,
        role: str,
    ) -> VendorUserSummary:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        normalized_email = email.strip().lower()
        normalized_name = full_name.strip()
        if not normalized_name:
            raise VendorManagementServiceError("Full name is required.", status_code=400)

        try:
            parsed_role = VendorUserRole(role)
        except ValueError as exc:
            raise VendorManagementServiceError("Invalid vendor role.", status_code=400) from exc

        existing_vendor_user = (
            self._db.query(VendorUser)
            .filter(sa.func.lower(VendorUser.email) == normalized_email)
            .first()
        )
        if existing_vendor_user is not None:
            raise VendorManagementServiceError(
                "A vendor user with this email already exists.",
                status_code=409,
            )

        existing_internal_user = (
            self._db.query(InternalUser)
            .filter(sa.func.lower(InternalUser.email) == normalized_email)
            .first()
        )
        if existing_internal_user is not None:
            raise VendorManagementServiceError(
                "This email is already used by an internal user.",
                status_code=409,
            )

        user = VendorUser(
            vendor_id=vendor.vendor_id,
            email=normalized_email,
            full_name=normalized_name,
            password_hash=None,
            role=parsed_role,
            is_active=False,
        )
        self._db.add(user)
        self._db.commit()
        self._db.refresh(user)
        return self._build_user_summary(user)

    def update_vendor_user(
        self,
        *,
        vendor_id: UUID,
        user_id: UUID,
        email: str,
        full_name: str,
        role: str,
    ) -> VendorUserSummary:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        user = (
            self._db.query(VendorUser)
            .options(joinedload(VendorUser.invites))
            .filter(
                VendorUser.user_id == user_id,
                VendorUser.vendor_id == vendor_id,
            )
            .first()
        )
        if user is None:
            raise VendorManagementServiceError("Vendor user not found.", status_code=404)

        normalized_email = email.strip().lower()
        normalized_name = full_name.strip()
        if not normalized_name:
            raise VendorManagementServiceError("Full name is required.", status_code=400)

        try:
            parsed_role = VendorUserRole(role)
        except ValueError as exc:
            raise VendorManagementServiceError("Invalid vendor role.", status_code=400) from exc

        existing_vendor_user = (
            self._db.query(VendorUser)
            .filter(
                sa.func.lower(VendorUser.email) == normalized_email,
                VendorUser.user_id != user.user_id,
            )
            .first()
        )
        if existing_vendor_user is not None:
            raise VendorManagementServiceError(
                "A vendor user with this email already exists.",
                status_code=409,
            )

        existing_internal_user = (
            self._db.query(InternalUser)
            .filter(sa.func.lower(InternalUser.email) == normalized_email)
            .first()
        )
        if existing_internal_user is not None:
            raise VendorManagementServiceError(
                "This email is already used by an internal user.",
                status_code=409,
            )

        user.email = normalized_email
        user.full_name = normalized_name
        user.role = parsed_role

        self._db.add(user)
        self._db.commit()
        self._db.refresh(user)
        return self._build_user_summary(user)

    def deactivate_vendor_user(
        self,
        *,
        vendor_id: UUID,
        user_id: UUID,
    ) -> None:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        user = (
            self._db.query(VendorUser)
            .filter(
                VendorUser.user_id == user_id,
                VendorUser.vendor_id == vendor_id,
            )
            .first()
        )
        if user is None:
            raise VendorManagementServiceError("Vendor user not found.", status_code=404)

        now = datetime.now(UTC)

        user.is_active = False

        active_sessions = (
            self._db.query(AuthSession)
            .filter(
                AuthSession.vendor_user_id == user.user_id,
                AuthSession.revoked_at.is_(None),
            )
            .all()
        )
        for session in active_sessions:
            session.revoked_at = now
            self._db.add(session)

        active_invites = (
            self._db.query(VendorUserInvite)
            .filter(
                VendorUserInvite.user_id == user.user_id,
                VendorUserInvite.used_at.is_(None),
                VendorUserInvite.revoked_at.is_(None),
            )
            .all()
        )
        for invite in active_invites:
            invite.revoked_at = now
            self._db.add(invite)

        self._db.add(user)
        self._db.commit()

    def generate_vendor_user_invite(
        self,
        *,
        vendor_id: UUID,
        user_id: UUID,
        invited_by_user_id: UUID,
        setup_base_url: str,
    ) -> tuple[VendorInviteSummary, str, VendorInviteEmailPreview]:
        vendor = self._db.get(Vendor, vendor_id)
        if vendor is None:
            raise VendorManagementServiceError("Vendor not found.", status_code=404)

        user = (
            self._db.query(VendorUser)
            .filter(
                VendorUser.user_id == user_id,
                VendorUser.vendor_id == vendor_id,
            )
            .first()
        )
        if user is None:
            raise VendorManagementServiceError("Vendor user not found.", status_code=404)
        if user.is_active:
            raise VendorManagementServiceError(
                "Active vendor users do not need an invite. Use their existing email/password login.",
                status_code=400,
            )

        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = datetime.now(UTC)

        active_invites = (
            self._db.query(VendorUserInvite)
            .filter(
                VendorUserInvite.user_id == user.user_id,
                VendorUserInvite.used_at.is_(None),
                VendorUserInvite.revoked_at.is_(None),
            )
            .all()
        )
        for invite in active_invites:
            invite.revoked_at = now
            self._db.add(invite)

        invite = VendorUserInvite(
            user_id=user.user_id,
            vendor_id=vendor.vendor_id,
            email=user.email,
            token_hash=token_hash,
            invited_by_user_id=invited_by_user_id,
            expires_at=now + timedelta(days=7),
        )
        self._db.add(invite)
        self._db.commit()
        self._db.refresh(invite)

        setup_link = f"{setup_base_url.rstrip('/')}/auth/vendor-setup?token={token}"
        message = VendorInviteEmailMessage(
            recipient_email=user.email,
            recipient_name=user.full_name,
            vendor_name=vendor.vendor_name,
            role=user.role.value,
            setup_link=setup_link,
            expires_at=invite.expires_at,
            from_address=self._settings.password_reset_email_from_address,
            from_name=self._settings.password_reset_email_from_name,
        )
        preview = self._email_sender.build_preview(message)
        try:
            self._email_sender.send_vendor_invite(
                message
            )
        except Exception as exc:
            invite.revoked_at = datetime.now(UTC)
            self._db.add(invite)
            self._db.commit()
            raise VendorManagementServiceError(
                "Vendor invite email could not be sent right now.",
                status_code=502,
            ) from exc

        return (
            VendorInviteSummary(
                invite_id=invite.invite_id,
                expires_at=invite.expires_at,
                used_at=invite.used_at,
                revoked_at=invite.revoked_at,
                last_sent_at=invite.last_sent_at,
                status=self._derive_invite_status(invite),
            ),
            setup_link,
            preview,
        )

    def get_vendor_setup_context(self, *, token: str) -> dict[str, str]:
        invite, user, vendor = self._get_active_invite_context(token=token)
        _ = invite
        return {
            "email": user.email,
            "full_name": user.full_name,
            "vendor_name": vendor.vendor_name,
            "role": user.role.value,
        }

    def complete_vendor_setup(self, *, token: str, password: str) -> None:
        invite, user, _vendor = self._get_active_invite_context(token=token)
        now = datetime.now(UTC)
        user.password_hash = get_password_hash(password)
        user.is_active = True
        invite.used_at = now
        self._db.add(user)
        self._db.add(invite)
        self._db.commit()

    def _build_user_summary(self, user: VendorUser) -> VendorUserSummary:
        latest_invite = None
        if user.invites:
            latest_record = max(user.invites, key=lambda invite: invite.created_at)
            latest_invite = VendorInviteSummary(
                invite_id=latest_record.invite_id,
                expires_at=latest_record.expires_at,
                used_at=latest_record.used_at,
                revoked_at=latest_record.revoked_at,
                last_sent_at=latest_record.last_sent_at,
                status=self._derive_invite_status(latest_record),
            )

        return VendorUserSummary(
            user_id=user.user_id,
            email=user.email,
            full_name=user.full_name,
            role=user.role.value,
            is_active=user.is_active,
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            updated_at=user.updated_at,
            latest_invite=latest_invite,
        )

    @staticmethod
    def _build_terms_summary(term: VendorTerms) -> VendorTermsSummary:
        return VendorTermsSummary(
            vendor_terms_id=term.vendor_terms_id,
            source=term.source.value,
            effective_from=term.effective_from.isoformat(),
            effective_to=term.effective_to.isoformat() if term.effective_to else None,
            billing_frequency=term.billing_frequency.value if term.billing_frequency else None,
            payment_terms_days=term.payment_terms_days,
            payment_terms_text=term.payment_terms_text,
            payment_release_basis=(
                term.payment_release_basis.value if term.payment_release_basis else None
            ),
            contingent_on_client_payment=term.contingent_on_client_payment,
            payout_policy=term.payout_policy.value if term.payout_policy else None,
            currency_code=term.currency_code,
            payment_notes=term.payment_notes,
            is_default=term.is_default,
            is_active=term.is_active,
        )

    @staticmethod
    def _derive_invite_status(invite: VendorUserInvite) -> str:
        if invite.revoked_at is not None:
            return "REVOKED"
        if invite.used_at is not None:
            return "USED"
        if invite.expires_at <= datetime.now(invite.expires_at.tzinfo):
            return "EXPIRED"
        return "PENDING"

    def _get_active_invite_context(
        self,
        *,
        token: str,
    ) -> tuple[VendorUserInvite, VendorUser, Vendor]:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        invite = (
            self._db.query(VendorUserInvite)
            .options(
                joinedload(VendorUserInvite.user),
                joinedload(VendorUserInvite.vendor),
            )
            .filter(VendorUserInvite.token_hash == token_hash)
            .first()
        )
        if invite is None:
            raise VendorManagementServiceError("Invalid setup link.", status_code=404)
        if invite.revoked_at is not None:
            raise VendorManagementServiceError("This setup link has been revoked.", status_code=400)
        if invite.used_at is not None:
            raise VendorManagementServiceError("This setup link has already been used.", status_code=400)
        if invite.expires_at <= datetime.now(invite.expires_at.tzinfo):
            raise VendorManagementServiceError("This setup link has expired.", status_code=400)

        user = invite.user
        vendor = invite.vendor
        return invite, user, vendor

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
import sqlalchemy as sa
from sqlalchemy.orm import Session, joinedload

from app.api.dependencies import (
    get_auth_rate_limit_service,
    get_auth_session_service,
    get_current_internal_user,
    get_password_reset_service,
    resolve_authenticated_token,
    get_vendor_management_service,
)
from app.core.config import Settings, get_settings
from app.core.security import (
    JWTError,
    create_access_token,
    create_ws_ticket,
    decode_access_token,
    verify_password,
)
from app.db.session import get_db_session
from app.models.enums import VendorStatus, VendorUserRole
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser
from app.schemas.auth import (
    AuthenticatedUserProfile,
    ForgotPasswordCompleteRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    ForgotPasswordVerifyRequest,
    ForgotPasswordVerifyResponse,
    InternalLoginRequest,
    InternalLoginResponse,
    InternalUserProfile,
    LoginRequest,
    LoginResponse,
    VendorSetupContextResponse,
    VendorSetupCompleteRequest,
)
from app.services.auth_rate_limits import (
    AuthRateLimitExceededError,
    AuthRateLimitPolicy,
    AuthRateLimitService,
    AuthRateLimitTarget,
)
from app.services.auth_sessions import AuthSessionError, AuthSessionService
from app.services.password_reset import PasswordResetService, PasswordResetServiceError
from app.services.vendors import VendorManagementService, VendorManagementServiceError

router = APIRouter()


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    summary="Send a password reset OTP to a registered user email",
)
def request_forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    settings: Settings = Depends(get_settings),
    auth_rate_limit_service: AuthRateLimitService = Depends(get_auth_rate_limit_service),
    password_reset_service: PasswordResetService = Depends(get_password_reset_service),
) -> ForgotPasswordResponse:
    targets = _build_forgot_password_request_targets(
        settings=settings,
        request=request,
        email=payload.email,
    )
    _enforce_auth_rate_limit(
        action="forgot-password-request",
        targets=targets,
        auth_rate_limit_service=auth_rate_limit_service,
    )
    auth_rate_limit_service.record_attempt(
        action="forgot-password-request",
        targets=targets,
    )

    try:
        result = password_reset_service.request_password_reset(email=payload.email)
        return ForgotPasswordResponse(
            email=result.email,
            expires_in=result.expires_in_seconds,
            detail="A verification code has been sent to the registered email address.",
        )
    except PasswordResetServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/forgot-password/verify",
    response_model=ForgotPasswordVerifyResponse,
    summary="Verify a password reset OTP",
)
def verify_forgot_password_otp(
    request: Request,
    payload: ForgotPasswordVerifyRequest,
    settings: Settings = Depends(get_settings),
    auth_rate_limit_service: AuthRateLimitService = Depends(get_auth_rate_limit_service),
    password_reset_service: PasswordResetService = Depends(get_password_reset_service),
) -> ForgotPasswordVerifyResponse:
    targets = _build_forgot_password_verify_targets(
        settings=settings,
        request=request,
        email=payload.email,
    )
    _enforce_auth_rate_limit(
        action="forgot-password-verify",
        targets=targets,
        auth_rate_limit_service=auth_rate_limit_service,
    )

    try:
        result = password_reset_service.verify_otp(email=payload.email, otp=payload.otp)
        auth_rate_limit_service.clear(
            action="forgot-password-verify",
            targets=targets,
        )
        return ForgotPasswordVerifyResponse(
            reset_token=result.reset_token,
            expires_in=result.expires_in_seconds,
            detail="Verification code accepted. You can now set a new password.",
        )
    except PasswordResetServiceError as exc:
        if 400 <= exc.status_code < 500:
            auth_rate_limit_service.register_failure(
                action="forgot-password-verify",
                targets=targets,
            )
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/forgot-password/reset",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Complete a password reset after OTP verification",
)
def complete_forgot_password_reset(
    payload: ForgotPasswordCompleteRequest,
    password_reset_service: PasswordResetService = Depends(get_password_reset_service),
) -> None:
    try:
        password_reset_service.reset_password(
            reset_token=payload.reset_token,
            password=payload.password,
        )
    except PasswordResetServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/login", response_model=LoginResponse, summary="Unified portal login")
def login(
    request: Request,
    payload: LoginRequest,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    auth_rate_limit_service: AuthRateLimitService = Depends(get_auth_rate_limit_service),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> LoginResponse:
    targets = _build_login_targets(settings=settings, request=request, email=payload.email)
    _enforce_auth_rate_limit(
        action="portal-login",
        targets=targets,
        auth_rate_limit_service=auth_rate_limit_service,
    )

    internal_user = _get_valid_internal_user(db, payload.email, payload.password)
    if internal_user is not None:
        issued_at, expires_at = _build_access_token_window(settings)
        session_id = uuid4()
        auth_session_service.create_session(
            session_id=session_id,
            user_type="internal",
            internal_user_id=internal_user.internal_user_id,
            issued_at=issued_at,
            expires_at=expires_at,
            commit=False,
        )
        _persist_last_login(db, internal_user)
        auth_rate_limit_service.clear(action="portal-login", targets=targets)
        access_token = _create_internal_access_token(
            internal_user,
            session_id=session_id,
            issued_at=issued_at,
            expires_at=expires_at,
        )
        return LoginResponse(
            access_token=access_token,
            expires_in=settings.jwt_access_token_expire_minutes * 60,
            user=_build_internal_profile(internal_user),
        )

    vendor_user = _get_valid_vendor_user(db, payload.email, payload.password)
    if vendor_user is not None:
        issued_at, expires_at = _build_access_token_window(settings)
        session_id = uuid4()
        auth_session_service.create_session(
            session_id=session_id,
            user_type="vendor",
            vendor_user_id=vendor_user.user_id,
            issued_at=issued_at,
            expires_at=expires_at,
            commit=False,
        )
        _persist_last_login(db, vendor_user)
        auth_rate_limit_service.clear(action="portal-login", targets=targets)
        access_token = _create_vendor_access_token(
            vendor_user,
            session_id=session_id,
            issued_at=issued_at,
            expires_at=expires_at,
        )
        return LoginResponse(
            access_token=access_token,
            expires_in=settings.jwt_access_token_expire_minutes * 60,
            user=_build_vendor_profile(vendor_user),
        )

    auth_rate_limit_service.register_failure(action="portal-login", targets=targets)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid email or password.",
    )


@router.post(
    "/internal/login",
    response_model=InternalLoginResponse,
    summary="Internal user login",
)
def internal_login(
    request: Request,
    payload: InternalLoginRequest,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    auth_rate_limit_service: AuthRateLimitService = Depends(get_auth_rate_limit_service),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> InternalLoginResponse:
    targets = _build_login_targets(settings=settings, request=request, email=payload.email)
    _enforce_auth_rate_limit(
        action="internal-login",
        targets=targets,
        auth_rate_limit_service=auth_rate_limit_service,
    )

    user = _get_valid_internal_user(db, payload.email, payload.password)
    if user is None:
        auth_rate_limit_service.register_failure(action="internal-login", targets=targets)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    issued_at, expires_at = _build_access_token_window(settings)
    session_id = uuid4()
    auth_session_service.create_session(
        session_id=session_id,
        user_type="internal",
        internal_user_id=user.internal_user_id,
        issued_at=issued_at,
        expires_at=expires_at,
        commit=False,
    )
    _persist_last_login(db, user)
    auth_rate_limit_service.clear(action="internal-login", targets=targets)
    access_token = _create_internal_access_token(
        user,
        session_id=session_id,
        issued_at=issued_at,
        expires_at=expires_at,
    )

    return InternalLoginResponse(
        access_token=access_token,
        expires_in=settings.jwt_access_token_expire_minutes * 60,
        user=InternalUserProfile.model_validate(user, from_attributes=True),
    )


@router.get("/me", response_model=InternalUserProfile, summary="Get current internal user")
@router.get(
    "/internal/me",
    response_model=InternalUserProfile,
    summary="Get current internal user",
)
def get_internal_me(
    current_user: InternalUser = Depends(get_current_internal_user),
) -> InternalUserProfile:
    return InternalUserProfile.model_validate(current_user, from_attributes=True)


@router.get(
    "/session/me",
    response_model=AuthenticatedUserProfile,
    summary="Get current authenticated portal user",
)
def get_authenticated_me(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db_session),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> AuthenticatedUserProfile:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = resolve_authenticated_token(
            token,
            auth_session_service=auth_session_service,
        )
    except (JWTError, AuthSessionError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc

    user_type = payload.get("user_type")
    user_id = str(payload.get("user_id", ""))

    if user_type == "vendor":
        user = (
            db.query(VendorUser)
            .options(joinedload(VendorUser.vendor))
            .filter(VendorUser.user_id == user_id)
            .first()
        )
        if user is None or not user.is_active or user.vendor.status != VendorStatus.ACTIVE:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User is not authorized.",
            )
        return _build_vendor_profile(user)

    user = db.get(InternalUser, user_id)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User is not authorized.",
        )
    return _build_internal_profile(user)


@router.get(
    "/vendor-setup",
    response_model=VendorSetupContextResponse,
    summary="Validate vendor setup link",
)
def get_vendor_setup_context(
    token: str,
    vendor_management_service: VendorManagementService = Depends(get_vendor_management_service),
) -> VendorSetupContextResponse:
    try:
        context = vendor_management_service.get_vendor_setup_context(token=token)
        return VendorSetupContextResponse(**context)
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/vendor-setup/complete",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Complete vendor password setup",
)
def complete_vendor_setup(
    payload: VendorSetupCompleteRequest,
    vendor_management_service: VendorManagementService = Depends(get_vendor_management_service),
) -> None:
    try:
        vendor_management_service.complete_vendor_setup(
            token=payload.token,
            password=payload.password,
        )
    except VendorManagementServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/ws-ticket",
    summary="Mint a short-lived ticket for the WebSocket handshake",
)
def issue_ws_ticket(
    authorization: str | None = Header(default=None),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> dict[str, object]:
    """Exchange a valid session JWT for a short-lived, audience-scoped WS ticket.

    The browser uses the ticket to authenticate the WebSocket handshake without
    ever holding the long-lived access token in JavaScript memory.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = resolve_authenticated_token(
            token,
            auth_session_service=auth_session_service,
        )
    except (JWTError, AuthSessionError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    jti = payload.get("jti")
    user_id = payload.get("user_id")
    if not jti or not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    ticket, expires_in = create_ws_ticket(
        session_jti=str(jti),
        user_id=str(user_id),
        user_type=payload.get("user_type"),
    )
    return {"ticket": ticket, "expires_in": expires_in}


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke the current authentication session",
)
def logout(
    authorization: str | None = Header(default=None),
    auth_session_service: AuthSessionService = Depends(get_auth_session_service),
) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        return

    token = authorization.removeprefix("Bearer ").strip()
    try:
        payload = decode_access_token(token)
    except JWTError:
        return

    auth_session_service.revoke_token_payload(payload)


def _get_valid_internal_user(
    db: Session,
    email: str,
    password: str,
) -> InternalUser | None:
    normalized_email = email.strip().lower()
    user = (
        db.query(InternalUser)
        .filter(sa.func.lower(InternalUser.email) == normalized_email)
        .first()
    )
    if user is None or not user.is_active:
        return None
    if not verify_password(password, user.password_hash):
        return None
    return user


def _get_valid_vendor_user(
    db: Session,
    email: str,
    password: str,
) -> VendorUser | None:
    normalized_email = email.strip().lower()
    user = (
        db.query(VendorUser)
        .options(joinedload(VendorUser.vendor))
        .filter(sa.func.lower(VendorUser.email) == normalized_email)
        .first()
    )
    if user is None or not user.is_active:
        return None
    if user.vendor.status != VendorStatus.ACTIVE:
        return None
    if not verify_password(password, user.password_hash):
        return None
    return user


def _persist_last_login(db: Session, user: InternalUser | VendorUser) -> None:
    user.last_login_at = datetime.now(UTC)
    db.add(user)
    db.commit()


def _create_internal_access_token(
    user: InternalUser,
    *,
    session_id: UUID,
    issued_at: datetime,
    expires_at: datetime,
) -> str:
    return create_access_token(
        {
            "sub": str(user.internal_user_id),
            "jti": str(session_id),
            "user_id": str(user.internal_user_id),
            "user_type": "internal",
            "portal_role": "axiom",
            "role": user.role.value,
            "email": user.email,
        },
        issued_at=issued_at,
        expires_at=expires_at,
    )


def _create_vendor_access_token(
    user: VendorUser,
    *,
    session_id: UUID,
    issued_at: datetime,
    expires_at: datetime,
) -> str:
    return create_access_token(
        {
            "sub": str(user.user_id),
            "jti": str(session_id),
            "user_id": str(user.user_id),
            "user_type": "vendor",
            "portal_role": "vendor",
            "role": user.role.value,
            "email": user.email,
            "vendor_id": str(user.vendor_id),
        },
        issued_at=issued_at,
        expires_at=expires_at,
    )


def _get_internal_title(role: str) -> str:
    if role == "SUPER_ADMIN":
        return "Super Admin"
    if role == "FINANCE_ADMIN":
        return "Finance Admin"
    return "Axiom Team Member"


def _get_vendor_title(role: str) -> str:
    if role == VendorUserRole.VENDOR_ADMIN.value:
        return "Vendor Admin"
    if role == VendorUserRole.VENDOR_BILLING.value:
        return "Vendor Billing"
    return "Vendor User"


def _build_access_token_window(settings: Settings) -> tuple[datetime, datetime]:
    issued_at = datetime.now(UTC)
    expires_at = issued_at + timedelta(minutes=settings.jwt_access_token_expire_minutes)
    return issued_at, expires_at


def _build_internal_profile(user: InternalUser) -> AuthenticatedUserProfile:
    return AuthenticatedUserProfile(
        user_type="internal",
        portal_role="axiom",
        email=user.email,
        full_name=user.full_name,
        role=user.role.value,
        organization="Axiom Finance Operations",
        title=_get_internal_title(user.role.value),
        internal_user_id=user.internal_user_id,
    )


def _build_vendor_profile(user: VendorUser) -> AuthenticatedUserProfile:
    return AuthenticatedUserProfile(
        user_type="vendor",
        portal_role="vendor",
        email=user.email,
        full_name=user.full_name,
        role=user.role.value,
        organization=user.vendor.vendor_name,
        title=_get_vendor_title(user.role.value),
        vendor_user_id=user.user_id,
        vendor_id=user.vendor_id,
    )


def _enforce_auth_rate_limit(
    *,
    action: str,
    targets: list[AuthRateLimitTarget],
    auth_rate_limit_service: AuthRateLimitService,
) -> None:
    try:
        auth_rate_limit_service.ensure_allowed(action=action, targets=targets)
    except AuthRateLimitExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=exc.detail,
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc


def _build_login_targets(
    *,
    settings: Settings,
    request: Request,
    email: str,
) -> list[AuthRateLimitTarget]:
    return _build_rate_limit_targets(
        settings=settings,
        request=request,
        email=email,
        email_max_attempts=settings.auth_login_max_attempts_per_email,
        ip_max_attempts=settings.auth_login_max_attempts_per_ip,
        blocked_message="Too many sign-in attempts. Please try again later.",
    )


def _build_forgot_password_request_targets(
    *,
    settings: Settings,
    request: Request,
    email: str,
) -> list[AuthRateLimitTarget]:
    return _build_rate_limit_targets(
        settings=settings,
        request=request,
        email=email,
        email_max_attempts=settings.auth_password_reset_request_max_attempts_per_email,
        ip_max_attempts=settings.auth_password_reset_request_max_attempts_per_ip,
        blocked_message="Too many password reset requests. Please try again later.",
    )


def _build_forgot_password_verify_targets(
    *,
    settings: Settings,
    request: Request,
    email: str,
) -> list[AuthRateLimitTarget]:
    return _build_rate_limit_targets(
        settings=settings,
        request=request,
        email=email,
        email_max_attempts=settings.auth_password_reset_verify_max_attempts_per_email,
        ip_max_attempts=settings.auth_password_reset_verify_max_attempts_per_ip,
        blocked_message="Too many verification attempts. Please request a new code or try again later.",
    )


def _build_rate_limit_targets(
    *,
    settings: Settings,
    request: Request,
    email: str,
    email_max_attempts: int,
    ip_max_attempts: int,
    blocked_message: str,
) -> list[AuthRateLimitTarget]:
    normalized_email = email.strip().lower()
    client_ip = _get_client_ip(request)
    window = timedelta(minutes=settings.auth_rate_limit_window_minutes)
    block_duration = timedelta(minutes=settings.auth_rate_limit_block_minutes)

    targets = [
        AuthRateLimitTarget(
            scope_type="email",
            scope_value=normalized_email,
            policy=AuthRateLimitPolicy(
                max_attempts=email_max_attempts,
                window=window,
                block_duration=block_duration,
                blocked_message=blocked_message,
            ),
        )
    ]

    if client_ip:
        targets.append(
            AuthRateLimitTarget(
                scope_type="ip",
                scope_value=client_ip,
                policy=AuthRateLimitPolicy(
                    max_attempts=ip_max_attempts,
                    window=window,
                    block_duration=block_duration,
                    blocked_message=blocked_message,
                ),
            )
        )

    return targets


def _get_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "")
    if forwarded_for:
        first_hop = forwarded_for.split(",")[0].strip()
        if first_hop:
            return first_hop
    return request.client.host if request.client else ""

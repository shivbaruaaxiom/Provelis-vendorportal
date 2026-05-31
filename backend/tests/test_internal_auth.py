from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_password_reset_service
from app.core.security import create_access_token, pwd_context
from app.db.session import get_db_session
from app.main import app
from app.models.enums import InternalUserRole
from app.services.password_reset import PasswordResetServiceError


class DummyInternalUser:
    def __init__(
        self,
        *,
        internal_user_id,
        email: str,
        full_name: str,
        role: InternalUserRole,
        password_hash: str | None,
        is_active: bool,
    ) -> None:
        self.internal_user_id = internal_user_id
        self.email = email
        self.full_name = full_name
        self.role = role
        self.password_hash = password_hash
        self.is_active = is_active
        self.last_login_at = None


class DummyQuery:
    def __init__(self, user: DummyInternalUser | None) -> None:
        self._user = user

    def filter(self, *_args, **_kwargs) -> DummyQuery:
        return self

    def first(self) -> DummyInternalUser | None:
        return self._user


class DummySession:
    def __init__(self, user: DummyInternalUser | None) -> None:
        self.user = user
        self.committed = False

    def query(self, *_args, **_kwargs) -> DummyQuery:
        return DummyQuery(self.user)

    def add(self, _instance) -> None:
        return None

    def commit(self) -> None:
        self.committed = True

    def get(self, *_args, **_kwargs) -> DummyInternalUser | None:
        return self.user


class DummyPasswordResetService:
    def __init__(self) -> None:
        self.request_error: PasswordResetServiceError | None = None
        self.verify_error: PasswordResetServiceError | None = None
        self.reset_error: PasswordResetServiceError | None = None
        self.request_calls: list[str] = []
        self.verify_calls: list[tuple[str, str]] = []
        self.reset_calls: list[tuple[str, str]] = []

    def request_password_reset(self, *, email: str):
        self.request_calls.append(email)
        if self.request_error is not None:
            raise self.request_error
        return SimpleNamespace(
            email=email.lower(),
            expires_in_seconds=600,
            delivery=SimpleNamespace(preview_code="123456"),
        )

    def verify_otp(self, *, email: str, otp: str):
        self.verify_calls.append((email, otp))
        if self.verify_error is not None:
            raise self.verify_error
        return SimpleNamespace(
            reset_token="reset-token-1234567890abcd",
            expires_in_seconds=900,
        )

    def reset_password(self, *, reset_token: str, password: str) -> None:
        self.reset_calls.append((reset_token, password))
        if self.reset_error is not None:
            raise self.reset_error


@pytest.fixture
def internal_user() -> DummyInternalUser:
    return DummyInternalUser(
        internal_user_id=uuid4(),
        email="admin@example.com",
        full_name="Admin User",
        role=InternalUserRole.SUPER_ADMIN,
        password_hash=pwd_context.hash("secret123"),
        is_active=True,
    )


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def test_internal_login_returns_access_token(
    client: TestClient,
    internal_user: DummyInternalUser,
) -> None:
    session = DummySession(internal_user)
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.post(
        "/api/v1/auth/internal/login",
        json={"email": "admin@example.com", "password": "secret123"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["token_type"] == "bearer"
    assert payload["user"]["email"] == "admin@example.com"
    assert payload["user"]["role"] == "SUPER_ADMIN"
    assert session.committed is True
    assert internal_user.last_login_at is not None


def test_internal_login_rejects_invalid_password(
    client: TestClient,
    internal_user: DummyInternalUser,
) -> None:
    session = DummySession(internal_user)
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.post(
        "/api/v1/auth/internal/login",
        json={"email": "admin@example.com", "password": "wrong-password"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password."


def test_internal_me_returns_current_user(
    client: TestClient,
    internal_user: DummyInternalUser,
) -> None:
    token = create_access_token(
        {
            "sub": str(internal_user.internal_user_id),
            "user_id": str(internal_user.internal_user_id),
            "role": internal_user.role.value,
            "email": internal_user.email,
        }
    )
    session = DummySession(internal_user)
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.get(
        "/api/v1/auth/internal/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "internal_user_id": str(internal_user.internal_user_id),
        "email": internal_user.email,
        "full_name": internal_user.full_name,
        "role": internal_user.role.value,
    }


def test_internal_me_rejects_missing_token(client: TestClient) -> None:
    response = client.get("/api/v1/auth/internal/me")

    assert response.status_code == 401
    assert response.json()["detail"] == "Authentication required."


def test_forgot_password_request_returns_verification_payload(
    client: TestClient,
) -> None:
    service = DummyPasswordResetService()
    app.dependency_overrides[get_password_reset_service] = lambda: service

    response = client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "Admin@Example.com"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "email": "admin@example.com",
        "expires_in": 600,
        "delivery_channel": "email",
        "detail": "A verification code has been sent to the registered email address.",
        "dev_otp_code": "123456",
    }
    assert service.request_calls == ["Admin@Example.com"]


def test_forgot_password_verify_returns_reset_token(
    client: TestClient,
) -> None:
    service = DummyPasswordResetService()
    app.dependency_overrides[get_password_reset_service] = lambda: service

    response = client.post(
        "/api/v1/auth/forgot-password/verify",
        json={"email": "admin@example.com", "otp": "123456"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "reset_token": "reset-token-1234567890abcd",
        "expires_in": 900,
        "detail": "Verification code accepted. You can now set a new password.",
    }
    assert service.verify_calls == [("admin@example.com", "123456")]


def test_forgot_password_reset_completes_after_verification(
    client: TestClient,
) -> None:
    service = DummyPasswordResetService()
    app.dependency_overrides[get_password_reset_service] = lambda: service

    response = client.post(
        "/api/v1/auth/forgot-password/reset",
        json={"reset_token": "reset-token-1234567890abcd", "password": "NewSecret123"},
    )

    assert response.status_code == 204
    assert response.content == b""
    assert service.reset_calls == [("reset-token-1234567890abcd", "NewSecret123")]


def test_forgot_password_request_returns_service_error_detail(
    client: TestClient,
) -> None:
    service = DummyPasswordResetService()
    service.request_error = PasswordResetServiceError(
        "No active account was found for this email address.",
        status_code=404,
    )
    app.dependency_overrides[get_password_reset_service] = lambda: service

    response = client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "missing@example.com"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "No active account was found for this email address."

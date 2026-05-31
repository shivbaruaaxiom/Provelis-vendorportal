from __future__ import annotations

import io
from datetime import UTC, datetime
from urllib import error
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.api.dependencies import get_db_session, get_quickbooks_oauth_service
from app.core.config import Settings
from app.main import app
from app.models.enums import InternalUserRole
import app.services.quickbooks_oauth as quickbooks_oauth_module
from app.services.quickbooks_oauth import (
    OAuthStateRecord,
    QuickbooksOAuthError,
    QuickbooksOAuthService,
    QuickbooksTokenPayload,
)


class DummyInternalUser:
    def __init__(
        self, *, internal_user_id, role: InternalUserRole, is_active: bool = True
    ):
        self.internal_user_id = internal_user_id
        self.role = role
        self.is_active = is_active


class DummyConnection:
    def __init__(self) -> None:
        self.id = uuid4()
        self.realm_id = ""
        self.access_token = ""
        self.refresh_token = ""
        self.environment = "sandbox"
        self.scopes = None
        self.connected_by_user_id = uuid4()
        now = datetime.now(UTC)
        self.connected_at = now
        self.updated_at = now
        self.access_token_expires_at = now
        self.refresh_token_expires_at = None
        self.disconnected_at = None
        self.is_active = True


class DummyQuery:
    def __init__(self, connection: DummyConnection | None) -> None:
        self._connection = connection

    def filter(self, *_args, **_kwargs) -> DummyQuery:
        return self

    def first(self) -> DummyConnection | None:
        return self._connection


class DummySession:
    def __init__(self, existing_connection: DummyConnection | None = None) -> None:
        self.connection = existing_connection
        self.committed = False

    def query(self, *_args, **_kwargs) -> DummyQuery:
        return DummyQuery(self.connection)

    def add(self, instance) -> None:
        self.connection = instance

    def commit(self) -> None:
        self.committed = True

    def refresh(self, _instance) -> None:
        return None


class StubQuickbooksOAuthService:
    def __init__(self) -> None:
        self.created_for_user_id: str | None = None
        self.state_to_consume: OAuthStateRecord | None = None
        self.token_payload: QuickbooksTokenPayload | None = None
        self.should_raise_exchange_error = False

    def create_state(self, user: DummyInternalUser, environment: str | None = None) -> str:
        self.created_for_user_id = str(user.internal_user_id)
        assert environment in (None, "sandbox", "production")
        return "generated-state"

    def build_authorization_url(self, state: str, environment: str | None = None) -> str:
        assert environment in (None, "sandbox", "production")
        return f"https://appcenter.intuit.com/connect/oauth2?state={state}"

    def consume_state(self, state: str) -> OAuthStateRecord | None:
        if state != "valid-state":
            return None
        return self.state_to_consume

    def exchange_code_for_tokens(
        self, *, code: str, realm_id: str, environment: str | None = None
    ) -> QuickbooksTokenPayload:
        assert environment in (None, "sandbox", "production")
        if self.should_raise_exchange_error:
            raise QuickbooksOAuthError("exchange failed")
        if self.token_payload is None:
            raise AssertionError("token_payload must be set in test")
        assert code == "auth-code"
        assert realm_id == self.token_payload.realm_id
        return self.token_payload

    def upsert_connection(
        self,
        *,
        db: DummySession,
        token_payload: QuickbooksTokenPayload,
        connected_by_user_id,
        environment: str | None = None,
    ):
        connection = db.connection or DummyConnection()
        connection.realm_id = token_payload.realm_id
        connection.environment = environment or "sandbox"
        connection.scopes = token_payload.scopes
        connection.connected_by_user_id = connected_by_user_id
        connection.connected_at = datetime.now(UTC)
        connection.updated_at = connection.connected_at
        connection.access_token_expires_at = token_payload.access_token_expires_at
        connection.refresh_token_expires_at = token_payload.refresh_token_expires_at
        connection.disconnected_at = None
        connection.is_active = True
        db.add(connection)
        db.commit()
        return connection


class FakeApiLogService:
    def __init__(self) -> None:
        self.entries = []

    def log_error(self, data) -> None:
        self.entries.append(data)


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def test_connect_redirects_super_admin_to_intuit(client: TestClient) -> None:
    service = StubQuickbooksOAuthService()
    user = DummyInternalUser(internal_user_id=uuid4(), role=InternalUserRole.SUPER_ADMIN)

    from app.api.dependencies import require_super_admin

    app.dependency_overrides[require_super_admin] = lambda: user
    app.dependency_overrides[get_quickbooks_oauth_service] = lambda: service

    response = client.get("/api/v1/integrations/qb/connect", follow_redirects=False)

    assert response.status_code == 307
    assert response.headers["location"].endswith("state=generated-state")
    assert service.created_for_user_id == str(user.internal_user_id)


def test_connect_rejects_non_super_admin(client: TestClient) -> None:
    service = StubQuickbooksOAuthService()

    from app.api.dependencies import require_super_admin

    def deny_access():
        from fastapi import HTTPException, status

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SUPER_ADMIN access required.",
        )

    app.dependency_overrides[require_super_admin] = deny_access
    app.dependency_overrides[get_quickbooks_oauth_service] = lambda: service

    response = client.get("/api/v1/integrations/qb/connect", follow_redirects=False)

    assert response.status_code == 403
    assert response.json()["detail"] == "SUPER_ADMIN access required."


def test_callback_persists_connection_after_token_exchange(client: TestClient) -> None:
    service = StubQuickbooksOAuthService()
    service.state_to_consume = OAuthStateRecord(
        user_id=uuid4(),
        expires_at=datetime.now(UTC),
    )
    service.token_payload = QuickbooksTokenPayload(
        realm_id="realm-123",
        access_token="access-token",
        refresh_token="refresh-token",
        access_token_expires_at=datetime.now(UTC),
        refresh_token_expires_at=datetime.now(UTC),
        scopes=["com.intuit.quickbooks.accounting"],
    )
    session = DummySession()

    app.dependency_overrides[get_quickbooks_oauth_service] = lambda: service
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.get(
        "/api/v1/integrations/qb/callback",
        params={"code": "auth-code", "realmId": "realm-123", "state": "valid-state"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["realm_id"] == "realm-123"
    assert payload["is_active"] is True
    assert payload["scopes"] == ["com.intuit.quickbooks.accounting"]
    assert session.committed is True


def test_callback_rejects_invalid_state(client: TestClient) -> None:
    service = StubQuickbooksOAuthService()
    session = DummySession()

    app.dependency_overrides[get_quickbooks_oauth_service] = lambda: service
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.get(
        "/api/v1/integrations/qb/callback",
        params={"code": "auth-code", "realmId": "realm-123", "state": "bad-state"},
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid or expired QuickBooks OAuth state."


def test_callback_maps_exchange_failure_to_bad_gateway(client: TestClient) -> None:
    service = StubQuickbooksOAuthService()
    service.state_to_consume = OAuthStateRecord(
        user_id=uuid4(),
        expires_at=datetime.now(UTC),
    )
    service.should_raise_exchange_error = True
    session = DummySession()

    app.dependency_overrides[get_quickbooks_oauth_service] = lambda: service
    app.dependency_overrides[get_db_session] = lambda: session

    response = client.get(
        "/api/v1/integrations/qb/callback",
        params={"code": "auth-code", "realmId": "realm-123", "state": "valid-state"},
    )

    assert response.status_code == 502
    assert response.json()["detail"] == "exchange failed"


def test_upsert_connection_encrypts_quickbooks_tokens() -> None:
    settings = Settings(
        QB_TOKEN_ENCRYPTION_KEYS=Fernet.generate_key().decode("utf-8")
    )
    service = QuickbooksOAuthService(settings)
    token_payload = QuickbooksTokenPayload(
        realm_id="realm-123",
        access_token="access-token",
        refresh_token="refresh-token",
        access_token_expires_at=datetime.now(UTC),
        refresh_token_expires_at=datetime.now(UTC),
        scopes=["com.intuit.quickbooks.accounting"],
    )
    session = DummySession()

    connection = service.upsert_connection(
        db=session,
        token_payload=token_payload,
        connected_by_user_id=uuid4(),
    )

    assert session.committed is True
    assert connection.access_token.startswith("enc:v1:")
    assert connection.refresh_token.startswith("enc:v1:")
    assert connection.access_token != "access-token"
    assert connection.refresh_token != "refresh-token"
    assert service.decrypt_stored_token(connection.access_token) == "access-token"
    assert service.decrypt_stored_token(connection.refresh_token) == "refresh-token"


def test_decrypt_stored_token_allows_legacy_plaintext() -> None:
    settings = Settings(
        QB_TOKEN_ENCRYPTION_KEYS=Fernet.generate_key().decode("utf-8")
    )
    service = QuickbooksOAuthService(settings)

    assert service.decrypt_stored_token("legacy-token") == "legacy-token"


def test_authorization_url_uses_sandbox_credentials_by_environment() -> None:
    settings = Settings(
        QB_ENVIRONMENT="sandbox",
        QB_SANDBOX_CLIENT_ID="sandbox-client-id",
        QB_SANDBOX_CLIENT_SECRET="sandbox-client-secret",
        QB_SANDBOX_REDIRECT_URI="https://example.com/sandbox/callback",
        QB_PRODUCTION_CLIENT_ID="production-client-id",
        QB_PRODUCTION_CLIENT_SECRET="production-client-secret",
        QB_PRODUCTION_REDIRECT_URI="https://example.com/production/callback",
    )
    service = QuickbooksOAuthService(settings)

    authorization_url = service.build_authorization_url("state-token")

    assert "client_id=sandbox-client-id" in authorization_url
    assert (
        "redirect_uri=https%3A%2F%2Fexample.com%2Fsandbox%2Fcallback"
        in authorization_url
    )


def test_authorization_url_uses_production_credentials_by_environment() -> None:
    settings = Settings(
        QB_ENVIRONMENT="production",
        QB_SANDBOX_CLIENT_ID="sandbox-client-id",
        QB_SANDBOX_CLIENT_SECRET="sandbox-client-secret",
        QB_SANDBOX_REDIRECT_URI="https://example.com/sandbox/callback",
        QB_PRODUCTION_CLIENT_ID="production-client-id",
        QB_PRODUCTION_CLIENT_SECRET="production-client-secret",
        QB_PRODUCTION_REDIRECT_URI="https://example.com/production/callback",
    )
    service = QuickbooksOAuthService(settings)

    authorization_url = service.build_authorization_url("state-token")

    assert "client_id=production-client-id" in authorization_url
    assert (
        "redirect_uri=https%3A%2F%2Fexample.com%2Fproduction%2Fcallback"
        in authorization_url
    )


def test_validate_configuration_reports_selected_environment_names() -> None:
    settings = Settings(
        QB_ENVIRONMENT="production",
        QB_CLIENT_ID="",
        QB_CLIENT_SECRET="",
        QB_REDIRECT_URI="",
        QB_PRODUCTION_CLIENT_ID="",
        QB_PRODUCTION_CLIENT_SECRET="",
        QB_PRODUCTION_REDIRECT_URI="",
    )
    service = QuickbooksOAuthService(settings)

    with pytest.raises(QuickbooksOAuthError) as exc_info:
        service.create_state(
            DummyInternalUser(
                internal_user_id=uuid4(),
                role=InternalUserRole.SUPER_ADMIN,
            )
        )

    assert "QB_PRODUCTION_CLIENT_ID or QB_CLIENT_ID" in str(exc_info.value)
    assert "QB_PRODUCTION_CLIENT_SECRET or QB_CLIENT_SECRET" in str(exc_info.value)
    assert "QB_PRODUCTION_REDIRECT_URI or QB_REDIRECT_URI" in str(exc_info.value)


def test_token_exchange_carries_intuit_tid_on_http_error(monkeypatch) -> None:
    settings = Settings(
        QB_SANDBOX_CLIENT_ID="client-id",
        QB_SANDBOX_CLIENT_SECRET="client-secret",
        QB_SANDBOX_REDIRECT_URI="https://example.com/qb/callback",
    )
    api_log_service = FakeApiLogService()
    service = QuickbooksOAuthService(settings, api_log_service=api_log_service)

    def fake_urlopen(req, timeout: int):
        assert timeout == 15
        raise error.HTTPError(
            req.full_url,
            400,
            "Bad Request",
            hdrs={"intuit_tid": "oauth-error-tid"},
            fp=io.BytesIO(b'{"error":"invalid_grant"}'),
        )

    monkeypatch.setattr(quickbooks_oauth_module.request, "urlopen", fake_urlopen)

    with pytest.raises(QuickbooksOAuthError) as exc_info:
        service.exchange_code_for_tokens(code="auth-code", realm_id="realm-123")

    assert exc_info.value.status_code == 400
    assert exc_info.value.intuit_tid == "oauth-error-tid"
    assert service.last_intuit_tid == "oauth-error-tid"
    assert len(api_log_service.entries) == 1
    log_entry = api_log_service.entries[0]
    assert log_entry.api_area == "intuit_oauth"
    assert log_entry.method == "POST"
    assert log_entry.realm_id == "realm-123"
    assert log_entry.environment == "sandbox"
    assert log_entry.status_code == 400
    assert log_entry.intuit_tid == "oauth-error-tid"
    assert log_entry.error_type == "HTTPError"
    assert log_entry.response_body == '{"error":"invalid_grant"}'

from __future__ import annotations

import io
import json
from datetime import UTC, datetime, timedelta
from urllib import error
from uuid import uuid4

import pytest

from app.services.quickbooks_client import QuickbooksClient, QuickbooksClientError
from app.services.quickbooks_oauth import QuickbooksTokenPayload


class DummyConnection:
    def __init__(
        self,
        *,
        realm_id: str = "realm-123",
        access_token: str = "initial-token",
        refresh_token: str = "initial-refresh",
    ) -> None:
        now = datetime.now(UTC)
        self.id = uuid4()
        self.realm_id = realm_id
        self.access_token = access_token
        self.refresh_token = refresh_token
        self.access_token_expires_at = now + timedelta(minutes=30)
        self.refresh_token_expires_at = now + timedelta(days=90)
        self.environment = "sandbox"
        self.scopes = ["com.intuit.quickbooks.accounting"]
        self.connected_by_user_id = uuid4()
        self.connected_at = now
        self.updated_at = now
        self.disconnected_at = None
        self.is_active = True


class StubQuickbooksOAuthService:
    def __init__(self, connection: DummyConnection | None) -> None:
        self.connection = connection
        self.ensure_calls = 0
        self.refresh_calls = 0
        self.decrypt_calls: list[str] = []
        self.upsert_payloads: list[QuickbooksTokenPayload] = []

    @property
    def api_base_url(self) -> str:
        return "https://sandbox-quickbooks.api.intuit.com"

    def get_active_connection(self, _db, environment: str | None = None) -> DummyConnection | None:
        assert environment in (None, "sandbox", "production")
        return self.connection

    def ensure_valid_access_token(
        self, *, db, connection: DummyConnection, connected_by_user_id
    ) -> DummyConnection:
        self.ensure_calls += 1
        assert db is not None
        assert connected_by_user_id == connection.connected_by_user_id
        return connection

    def refresh_tokens(
        self,
        *,
        realm_id: str,
        refresh_token: str,
        environment: str | None = None,
    ) -> QuickbooksTokenPayload:
        assert environment in (None, "sandbox", "production")
        self.refresh_calls += 1
        assert self.connection is not None
        assert realm_id == self.connection.realm_id
        assert refresh_token == "initial-refresh"
        return QuickbooksTokenPayload(
            realm_id=realm_id,
            access_token="refreshed-token",
            refresh_token="refreshed-refresh-token",
            access_token_expires_at=datetime.now(UTC) + timedelta(minutes=55),
            refresh_token_expires_at=datetime.now(UTC) + timedelta(days=100),
            scopes=self.connection.scopes,
        )

    def upsert_connection(
        self,
        *,
        db,
        token_payload: QuickbooksTokenPayload,
        connected_by_user_id,
        environment: str | None = None,
    ):
        assert environment in (None, "sandbox", "production")
        assert db is not None
        assert self.connection is not None
        assert connected_by_user_id == self.connection.connected_by_user_id
        self.upsert_payloads.append(token_payload)
        self.connection.access_token = token_payload.access_token
        self.connection.refresh_token = token_payload.refresh_token
        self.connection.access_token_expires_at = token_payload.access_token_expires_at
        self.connection.refresh_token_expires_at = token_payload.refresh_token_expires_at
        return self.connection

    def decrypt_stored_token(self, token: str) -> str:
        self.decrypt_calls.append(token)
        encrypted_values = {
            "enc:v1:initial-token": "initial-token",
            "enc:v1:initial-refresh": "initial-refresh",
            "enc:v1:refreshed-token": "refreshed-token",
        }
        return encrypted_values.get(token, token)


class FakeResponse:
    def __init__(self, body: str, headers: dict[str, str] | None = None) -> None:
        self._body = body
        self.headers = headers or {}

    def read(self) -> bytes:
        return self._body.encode("utf-8")

    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


class FakeApiLogService:
    def __init__(self) -> None:
        self.entries = []

    def log_error(self, data) -> None:
        self.entries.append(data)


def test_request_json_uses_active_connection_and_returns_payload() -> None:
    connection = DummyConnection(
        access_token="enc:v1:initial-token",
        refresh_token="enc:v1:initial-refresh",
    )
    oauth_service = StubQuickbooksOAuthService(connection)
    requests_seen: list[tuple[str, str | None]] = []

    def fake_urlopen(req, timeout: int):
        requests_seen.append((req.headers["Authorization"], req.full_url))
        assert timeout == 30
        return FakeResponse('{"QueryResponse": {"Vendor": []}}')

    client = QuickbooksClient(
        db=object(),
        oauth_service=oauth_service,
        urlopen=fake_urlopen,
    )

    payload = client.request_company_json(
        method="GET",
        realm_id=connection.realm_id,
        company_path="/query",
        query={"query": "select * from Vendor"},
    )

    assert payload == {"QueryResponse": {"Vendor": []}}
    assert client.last_intuit_tid is None
    assert oauth_service.ensure_calls == 1
    assert oauth_service.decrypt_calls == ["enc:v1:initial-token"]
    assert requests_seen == [
        (
            "Bearer initial-token",
            "https://sandbox-quickbooks.api.intuit.com/v3/company/realm-123/query?query=select+%2A+from+Vendor",
        )
    ]


def test_request_json_refreshes_and_retries_after_401() -> None:
    connection = DummyConnection()
    oauth_service = StubQuickbooksOAuthService(connection)
    auth_headers: list[str | None] = []
    calls = {"count": 0}

    def fake_urlopen(req, timeout: int):
        calls["count"] += 1
        auth_headers.append(req.headers["Authorization"])
        if calls["count"] == 1:
            raise error.HTTPError(
                req.full_url,
                401,
                "Unauthorized",
                hdrs=None,
                fp=io.BytesIO(b'{"Fault":{"Error":[{"Message":"Authentication failed"}]}}'),
            )
        assert timeout == 30
        return FakeResponse('{"CompanyInfo": {"CompanyName": "Axiom"}}')

    client = QuickbooksClient(
        db=object(),
        oauth_service=oauth_service,
        urlopen=fake_urlopen,
    )

    payload = client.get_company_info()

    assert payload == {"CompanyName": "Axiom"}
    assert oauth_service.refresh_calls == 1
    assert oauth_service.upsert_payloads[0].refresh_token == "refreshed-refresh-token"
    assert auth_headers == ["Bearer initial-token", "Bearer refreshed-token"]
    assert client.last_intuit_tid is None


def test_get_active_connection_raises_when_missing() -> None:
    client = QuickbooksClient(
        db=object(),
        oauth_service=StubQuickbooksOAuthService(connection=None),
    )

    with pytest.raises(QuickbooksClientError) as exc_info:
        client.get_active_connection()

    assert exc_info.value.status_code == 404
    assert exc_info.value.detail == "No active QuickBooks connection found."


def test_request_json_captures_intuit_tid_from_success_response() -> None:
    connection = DummyConnection()
    oauth_service = StubQuickbooksOAuthService(connection)
    api_log_service = FakeApiLogService()

    def fake_urlopen(_req, timeout: int):
        assert timeout == 30
        return FakeResponse(
            '{"QueryResponse": {"Vendor": []}}',
            headers={"intuit_tid": "gw-success-tid"},
        )

    client = QuickbooksClient(
        db=object(),
        oauth_service=oauth_service,
        api_log_service=api_log_service,
        urlopen=fake_urlopen,
    )

    payload = client.request_company_json(
        method="GET",
        realm_id=connection.realm_id,
        company_path="/query",
    )

    assert payload == {"QueryResponse": {"Vendor": []}}
    assert client.last_intuit_tid == "gw-success-tid"
    assert api_log_service.entries == []


def test_request_json_carries_intuit_tid_on_http_error() -> None:
    connection = DummyConnection()
    oauth_service = StubQuickbooksOAuthService(connection)
    api_log_service = FakeApiLogService()

    def fake_urlopen(req, timeout: int):
        assert timeout == 30
        raise error.HTTPError(
            req.full_url,
            400,
            "Bad Request",
            hdrs={"Intuit-Tid": "gw-error-tid"},
            fp=io.BytesIO(b'{"Fault":{"Error":[{"Message":"Invalid query"}]}}'),
        )

    client = QuickbooksClient(
        db=object(),
        oauth_service=oauth_service,
        api_log_service=api_log_service,
        urlopen=fake_urlopen,
    )

    with pytest.raises(QuickbooksClientError) as exc_info:
        client.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path="/query",
        )

    assert exc_info.value.status_code == 400
    assert exc_info.value.intuit_tid == "gw-error-tid"
    assert client.last_intuit_tid == "gw-error-tid"
    assert len(api_log_service.entries) == 1
    log_entry = api_log_service.entries[0]
    assert log_entry.api_area == "qbo_accounting"
    assert log_entry.method == "GET"
    assert log_entry.realm_id == "realm-123"
    assert log_entry.environment == "sandbox"
    assert log_entry.status_code == 400
    assert log_entry.intuit_tid == "gw-error-tid"
    assert log_entry.error_type == "HTTPError"
    assert "Invalid query" in log_entry.error_detail

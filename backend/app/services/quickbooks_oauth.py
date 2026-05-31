from __future__ import annotations

import json
import secrets
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib import error, parse, request
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.token_encryption import TokenEncryptionError, TokenEncryptionService
from app.models.internal_user import InternalUser
from app.models.quickbooks_connection import QuickbooksConnection
from app.services.quickbooks_api_logs import (
    QuickbooksApiErrorLogData,
    QuickbooksApiLogService,
)

INTUIT_AUTH_URL = "https://appcenter.intuit.com/connect/oauth2"
INTUIT_TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer"
QBO_SCOPE = "com.intuit.quickbooks.accounting"
QuickbooksEnvironment = Literal["sandbox", "production"]


class QuickbooksOAuthError(Exception):
    """Raised when the QuickBooks OAuth exchange fails."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        detail: str | None = None,
        intuit_tid: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.detail = detail or message
        self.intuit_tid = intuit_tid


@dataclass(slots=True)
class OAuthStateRecord:
    user_id: UUID
    expires_at: datetime
    environment: QuickbooksEnvironment = "sandbox"


@dataclass(slots=True)
class QuickbooksTokenPayload:
    realm_id: str
    access_token: str
    refresh_token: str
    access_token_expires_at: datetime
    refresh_token_expires_at: datetime | None
    scopes: list[str] | None


class QuickbooksOAuthService:
    def __init__(
        self,
        settings: Settings,
        api_log_service: QuickbooksApiLogService | None = None,
        token_encryption_service: TokenEncryptionService | None = None,
    ) -> None:
        self._settings = settings
        self.api_log_service = api_log_service
        self._token_encryption_service = (
            token_encryption_service
            if token_encryption_service is not None
            else TokenEncryptionService(settings.parsed_qb_token_encryption_keys)
        )
        self._state_store: dict[str, OAuthStateRecord] = {}
        self._state_lock = threading.Lock()
        self.last_intuit_tid: str | None = None

    def create_state(
        self,
        user: InternalUser,
        environment: QuickbooksEnvironment | None = None,
    ) -> str:
        selected_environment = environment or self._settings.qb_environment
        self._validate_configuration(selected_environment)
        state = secrets.token_urlsafe(32)
        expires_at = datetime.now(UTC) + timedelta(
            seconds=self._settings.qb_oauth_state_ttl_seconds
        )
        with self._state_lock:
            self._purge_expired_states()
            self._state_store[state] = OAuthStateRecord(
                user_id=user.internal_user_id,
                expires_at=expires_at,
                environment=selected_environment,
            )
        return state

    def consume_state(self, state: str) -> OAuthStateRecord | None:
        with self._state_lock:
            self._purge_expired_states()
            record = self._state_store.pop(state, None)
        if record is None or record.expires_at <= datetime.now(UTC):
            return None
        return record

    def build_authorization_url(
        self,
        state: str,
        environment: QuickbooksEnvironment | None = None,
    ) -> str:
        settings = self._settings_for_environment(environment)
        query = parse.urlencode(
            {
                "client_id": settings.active_qb_client_id,
                "response_type": "code",
                "scope": QBO_SCOPE,
                "redirect_uri": settings.active_qb_redirect_uri,
                "state": state,
            }
        )
        return f"{INTUIT_AUTH_URL}?{query}"

    def exchange_code_for_tokens(
        self,
        *,
        code: str,
        realm_id: str,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksTokenPayload:
        settings = self._settings_for_environment(environment)
        payload = parse.urlencode(
            {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": settings.active_qb_redirect_uri,
            }
        ).encode("utf-8")
        return self._execute_token_request(
            payload=payload,
            realm_id=realm_id,
            environment=environment,
        )

    def refresh_tokens(
        self,
        *,
        realm_id: str,
        refresh_token: str,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksTokenPayload:
        payload = parse.urlencode(
            {
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            }
        ).encode("utf-8")
        return self._execute_token_request(
            payload=payload,
            realm_id=realm_id,
            environment=environment,
        )

    def ensure_valid_access_token(
        self,
        *,
        db: Session,
        connection: QuickbooksConnection,
        connected_by_user_id: UUID,
    ) -> QuickbooksConnection:
        if connection.access_token_expires_at > datetime.now(UTC):
            return connection

        token_payload = self.refresh_tokens(
            realm_id=connection.realm_id,
            refresh_token=self.decrypt_stored_token(connection.refresh_token),
            environment=self._normalize_environment(connection.environment),
        )
        return self.upsert_connection(
            db=db,
            token_payload=token_payload,
            connected_by_user_id=connected_by_user_id,
            environment=self._normalize_environment(connection.environment),
        )

    def upsert_connection(
        self,
        *,
        db: Session,
        token_payload: QuickbooksTokenPayload,
        connected_by_user_id: UUID,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksConnection:
        selected_environment = environment or self._settings.qb_environment
        connection = (
            db.query(QuickbooksConnection)
            .filter(
                QuickbooksConnection.realm_id == token_payload.realm_id,
                QuickbooksConnection.environment == selected_environment,
            )
            .first()
        )
        now = datetime.now(UTC)

        if connection is None:
            connection = QuickbooksConnection(
                realm_id=token_payload.realm_id,
                connected_by_user_id=connected_by_user_id,
            )

        connection.access_token = self._token_encryption_service.encrypt(
            token_payload.access_token
        )
        connection.refresh_token = self._token_encryption_service.encrypt(
            token_payload.refresh_token
        )
        connection.access_token_expires_at = token_payload.access_token_expires_at
        connection.refresh_token_expires_at = token_payload.refresh_token_expires_at
        connection.environment = selected_environment
        connection.scopes = token_payload.scopes
        connection.connected_by_user_id = connected_by_user_id
        connection.connected_at = now
        connection.updated_at = now
        connection.disconnected_at = None
        connection.is_active = True

        db.add(connection)
        db.commit()
        db.refresh(connection)
        return connection

    def get_active_connection(
        self,
        db: Session,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksConnection | None:
        selected_environment = environment or self._settings.qb_environment
        return (
            db.query(QuickbooksConnection)
            .filter(
                QuickbooksConnection.is_active.is_(True),
                QuickbooksConnection.disconnected_at.is_(None),
                QuickbooksConnection.environment == selected_environment,
            )
            .order_by(QuickbooksConnection.updated_at.desc())
            .first()
        )

    def get_company_info(self, connection: QuickbooksConnection) -> dict[str, object]:
        environment = self._normalize_environment(connection.environment)
        access_token = self.decrypt_stored_token(connection.access_token)
        url = (
            f"{self.get_api_base_url(environment)}"
            f"/v3/company/{connection.realm_id}"
            f"/companyinfo/{connection.realm_id}"
        )
        req = request.Request(
            url,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Accept": "application/json",
            },
            method="GET",
        )

        try:
            with request.urlopen(req, timeout=15) as response:
                self.last_intuit_tid = self._extract_intuit_tid(
                    getattr(response, "headers", None)
                )
                raw_body = response.read().decode("utf-8")
        except error.HTTPError as exc:
            intuit_tid = self._extract_intuit_tid(
                getattr(exc, "headers", None) or getattr(exc, "hdrs", None)
            )
            self.last_intuit_tid = intuit_tid
            detail = exc.read().decode("utf-8", errors="replace")
            self._log_error(
                api_area="qbo_accounting",
                method="GET",
                url=url,
                realm_id=connection.realm_id,
                error_type="HTTPError",
                error_message=f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                intuit_tid=intuit_tid,
                error_detail=detail,
                response_body=detail,
                environment=environment,
            )
            raise QuickbooksOAuthError(
                f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                detail=detail,
                intuit_tid=intuit_tid,
            ) from exc
        except error.URLError as exc:
            self.last_intuit_tid = None
            self._log_error(
                api_area="qbo_accounting",
                method="GET",
                url=url,
                realm_id=connection.realm_id,
                error_type="URLError",
                error_message="QuickBooks API request failed due to a network error.",
                error_detail=str(exc.reason),
                environment=environment,
            )
            raise QuickbooksOAuthError(
                "QuickBooks API request failed due to a network error.",
                detail=str(exc.reason),
            ) from exc

        try:
            company_info_response = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            self._log_error(
                api_area="qbo_accounting",
                method="GET",
                url=url,
                realm_id=connection.realm_id,
                error_type="JSONDecodeError",
                error_message="QuickBooks API returned an invalid JSON response.",
                intuit_tid=self.last_intuit_tid,
                error_detail=raw_body,
                response_body=raw_body,
                environment=environment,
            )
            raise QuickbooksOAuthError(
                "QuickBooks API returned an invalid JSON response.",
                detail=raw_body,
                intuit_tid=self.last_intuit_tid,
            ) from exc

        company_info = company_info_response.get("CompanyInfo")
        if not isinstance(company_info, dict):
            self._log_error(
                api_area="qbo_accounting",
                method="GET",
                url=url,
                realm_id=connection.realm_id,
                error_type="UnexpectedPayload",
                error_message="QuickBooks API returned an unexpected company info payload.",
                intuit_tid=self.last_intuit_tid,
                error_detail=raw_body,
                response_body=raw_body,
                environment=environment,
            )
            raise QuickbooksOAuthError(
                "QuickBooks API returned an unexpected company info payload.",
                detail=raw_body,
                intuit_tid=self.last_intuit_tid,
            )

        return company_info

    @property
    def api_base_url(self) -> str:
        return self.get_api_base_url(self._settings.qb_environment)

    def get_api_base_url(self, environment: QuickbooksEnvironment | None = None) -> str:
        if (environment or self._settings.qb_environment) == "production":
            return "https://quickbooks.api.intuit.com"
        return "https://sandbox-quickbooks.api.intuit.com"

    def decrypt_stored_token(self, token: str) -> str:
        try:
            return self._token_encryption_service.decrypt(token)
        except TokenEncryptionError as exc:
            raise QuickbooksOAuthError(
                "Unable to decrypt stored QuickBooks token.",
                status_code=500,
                detail="QuickBooks token encryption key is invalid or missing.",
            ) from exc

    def _validate_configuration(
        self,
        environment: QuickbooksEnvironment | None = None,
    ) -> None:
        settings = self._settings_for_environment(environment)
        active_config = (
            settings.active_qb_client_id,
            settings.active_qb_client_secret,
            settings.active_qb_redirect_uri,
        )
        missing = [
            " or ".join(names)
            for names, value in zip(
                settings.active_qb_config_env_names,
                active_config,
                strict=True,
            )
            if not value
        ]
        if missing:
            raise QuickbooksOAuthError(
                f"Missing QuickBooks configuration: {', '.join(missing)}"
            )

    def _execute_token_request(
        self,
        *,
        payload: bytes,
        realm_id: str,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksTokenPayload:
        self._validate_configuration(environment)
        req = request.Request(
            INTUIT_TOKEN_URL,
            data=payload,
            headers={
                "Authorization": f"Basic {self._build_basic_auth_token(environment)}",
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
            method="POST",
        )

        try:
            with request.urlopen(req, timeout=15) as response:
                self.last_intuit_tid = self._extract_intuit_tid(
                    getattr(response, "headers", None)
                )
                raw_body = response.read().decode("utf-8")
        except error.HTTPError as exc:
            intuit_tid = self._extract_intuit_tid(
                getattr(exc, "headers", None) or getattr(exc, "hdrs", None)
            )
            self.last_intuit_tid = intuit_tid
            detail = exc.read().decode("utf-8", errors="replace")
            self._log_error(
                api_area="intuit_oauth",
                method="POST",
                url=INTUIT_TOKEN_URL,
                realm_id=realm_id,
                error_type="HTTPError",
                error_message=f"QuickBooks token exchange failed with status {exc.code}.",
                status_code=exc.code,
                intuit_tid=intuit_tid,
                error_detail=detail,
                response_body=detail,
                environment=environment,
            )
            raise QuickbooksOAuthError(
                f"QuickBooks token exchange failed with status {exc.code}: {detail}",
                status_code=exc.code,
                detail=detail,
                intuit_tid=intuit_tid,
            ) from exc
        except error.URLError as exc:
            self.last_intuit_tid = None
            self._log_error(
                api_area="intuit_oauth",
                method="POST",
                url=INTUIT_TOKEN_URL,
                realm_id=realm_id,
                error_type="URLError",
                error_message="QuickBooks token exchange failed due to a network error.",
                error_detail=str(exc.reason),
                environment=environment,
            )
            raise QuickbooksOAuthError(
                "QuickBooks token exchange failed due to a network error.",
                detail=str(exc.reason),
            ) from exc

        try:
            token_response = json.loads(raw_body)
            now = datetime.now(UTC)
            access_expires_in = int(token_response["expires_in"])
            refresh_expires_in_raw = token_response.get("x_refresh_token_expires_in")
            refresh_expires_in = (
                int(refresh_expires_in_raw)
                if refresh_expires_in_raw is not None
                else None
            )

            scopes: list[str] | None = None
            scope_value = token_response.get("scope") or token_response.get("scopes")
            if isinstance(scope_value, str):
                scopes = scope_value.split()
            elif isinstance(scope_value, list):
                scopes = [str(scope) for scope in scope_value]

            return QuickbooksTokenPayload(
                realm_id=realm_id,
                access_token=token_response["access_token"],
                refresh_token=token_response["refresh_token"],
                access_token_expires_at=now + timedelta(seconds=access_expires_in),
                refresh_token_expires_at=(
                    now + timedelta(seconds=refresh_expires_in)
                    if refresh_expires_in is not None
                    else None
                ),
                scopes=scopes,
            )
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            self._log_error(
                api_area="intuit_oauth",
                method="POST",
                url=INTUIT_TOKEN_URL,
                realm_id=realm_id,
                error_type=exc.__class__.__name__,
                error_message="QuickBooks returned an invalid token response.",
                intuit_tid=self.last_intuit_tid,
                error_detail=raw_body,
                response_body=raw_body,
                environment=environment,
            )
            raise QuickbooksOAuthError(
                "QuickBooks returned an invalid token response.",
                detail=raw_body,
                intuit_tid=self.last_intuit_tid,
            ) from exc

    def _build_basic_auth_token(
        self,
        environment: QuickbooksEnvironment | None = None,
    ) -> str:
        from base64 import b64encode

        settings = self._settings_for_environment(environment)
        return b64encode(
            (
                f"{settings.active_qb_client_id}:"
                f"{settings.active_qb_client_secret}"
            ).encode("utf-8")
        ).decode("utf-8")

    def _settings_for_environment(
        self,
        environment: QuickbooksEnvironment | None = None,
    ) -> Settings:
        if environment is None or environment == self._settings.qb_environment:
            return self._settings
        return self._settings.model_copy(update={"qb_environment": environment})

    @staticmethod
    def _normalize_environment(value: str | None) -> QuickbooksEnvironment:
        return "production" if value == "production" else "sandbox"

    def _purge_expired_states(self) -> None:
        now = datetime.now(UTC)
        expired_states = [
            state
            for state, record in self._state_store.items()
            if record.expires_at <= now
        ]
        for state in expired_states:
            self._state_store.pop(state, None)

    def _log_error(
        self,
        *,
        api_area: str,
        method: str,
        url: str,
        realm_id: str | None,
        error_type: str,
        error_message: str,
        status_code: int | None = None,
        intuit_tid: str | None = None,
        error_detail: str | None = None,
        response_body: str | bytes | dict[str, object] | list[object] | None = None,
        environment: QuickbooksEnvironment | None = None,
    ) -> None:
        if self.api_log_service is None:
            return

        self.api_log_service.log_error(
            QuickbooksApiErrorLogData(
                api_area=api_area,
                method=method,
                url=url,
                realm_id=realm_id,
                environment=environment or self._settings.qb_environment,
                error_type=error_type,
                error_message=error_message,
                status_code=status_code,
                intuit_tid=intuit_tid,
                error_detail=error_detail,
                response_body=response_body,
            )
        )

    @staticmethod
    def _extract_intuit_tid(headers: object) -> str | None:
        if headers is None:
            return None

        getter = getattr(headers, "get", None)
        if callable(getter):
            for header_name in ("intuit_tid", "Intuit-Tid", "intuit-tid"):
                value = getter(header_name)
                if value:
                    return str(value)

        if isinstance(headers, dict):
            for key, value in headers.items():
                if str(key).lower().replace("-", "_") == "intuit_tid" and value:
                    return str(value)

        return None

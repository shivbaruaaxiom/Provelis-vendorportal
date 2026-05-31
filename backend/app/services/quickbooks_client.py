from __future__ import annotations

import io
import json
import threading
from email.generator import _make_boundary
from email.message import Message
from typing import Any
from urllib import error, parse, request

import httpx
from sqlalchemy.orm import Session

from app.models.quickbooks_connection import QuickbooksConnection
from app.services.quickbooks_api_logs import (
    QuickbooksApiErrorLogData,
    QuickbooksApiLogService,
)
from app.services.quickbooks_oauth import QuickbooksOAuthError, QuickbooksOAuthService


_HTTPX_CLIENT_LOCK = threading.Lock()
_HTTPX_CLIENT: httpx.Client | None = None


def _get_shared_httpx_client() -> httpx.Client:
    global _HTTPX_CLIENT
    if _HTTPX_CLIENT is not None:
        return _HTTPX_CLIENT
    with _HTTPX_CLIENT_LOCK:
        if _HTTPX_CLIENT is None:
            _HTTPX_CLIENT = httpx.Client(
                timeout=30.0,
                limits=httpx.Limits(
                    max_keepalive_connections=10,
                    max_connections=20,
                    keepalive_expiry=60.0,
                ),
            )
        return _HTTPX_CLIENT


class _HttpxResponseAdapter:
    """Wraps an httpx.Response in the urllib response shape the client expects."""

    def __init__(self, response: httpx.Response) -> None:
        self._body = response.content
        self.headers = response.headers

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _HttpxResponseAdapter:
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


def _httpx_urlopen(req: request.Request, timeout: int = 30):
    """urllib.request.urlopen-compatible adapter backed by a pooled httpx.Client.

    Reuses TCP/TLS connections across calls (vs. urllib's per-call handshake),
    which materially cuts QuickBooks pagination latency.
    """
    client = _get_shared_httpx_client()
    method = req.get_method()
    url = req.full_url
    headers = {name: value for name, value in req.header_items()}
    content = req.data

    try:
        response = client.request(
            method,
            url,
            content=content,
            headers=headers,
            timeout=timeout,
        )
    except httpx.RequestError as exc:
        raise error.URLError(str(exc)) from exc

    if response.status_code >= 400:
        hdrs = Message()
        for key, value in response.headers.items():
            hdrs[key] = value
        raise error.HTTPError(
            url,
            response.status_code,
            response.reason_phrase or "",
            hdrs,
            io.BytesIO(response.content),
        )

    return _HttpxResponseAdapter(response)


class QuickbooksClientError(Exception):
    """Raised when the QuickBooks client cannot complete a request."""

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


class QuickbooksClient:
    def __init__(
        self,
        *,
        db: Session,
        oauth_service: QuickbooksOAuthService,
        api_log_service: QuickbooksApiLogService | None = None,
        urlopen=_httpx_urlopen,
    ) -> None:
        self._db = db
        self._oauth_service = oauth_service
        self._api_log_service = api_log_service or getattr(
            oauth_service, "api_log_service", None
        )
        self._urlopen = urlopen
        self.last_intuit_tid: str | None = None

    def get_active_connection(self, environment: str | None = None) -> QuickbooksConnection:
        connection = self._oauth_service.get_active_connection(self._db, environment)
        if connection is None:
            raise QuickbooksClientError(
                "No active QuickBooks connection found.",
                status_code=404,
            )
        return connection

    def get_company_info(self, environment: str | None = None) -> dict[str, Any]:
        connection = self.get_active_connection(environment)
        payload = self.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path=f"/companyinfo/{connection.realm_id}",
            environment=environment,
        )
        company_info = payload.get("CompanyInfo")
        if not isinstance(company_info, dict):
            raise QuickbooksClientError(
                "QuickBooks API returned an unexpected company info payload.",
                detail=json.dumps(payload),
            )
        return company_info

    def request_company_json(
        self,
        *,
        method: str,
        realm_id: str,
        company_path: str,
        query: dict[str, str | int | float | bool] | None = None,
        json_body: dict[str, Any] | list[Any] | None = None,
        headers: dict[str, str] | None = None,
        environment: str | None = None,
    ) -> Any:
        path = f"/v3/company/{realm_id}{company_path}"
        return self.request_json(
            method=method,
            path=path,
            query=query,
            json_body=json_body,
            headers=headers,
            environment=environment,
        )

    def request_company_bytes(
        self,
        *,
        method: str,
        realm_id: str,
        company_path: str,
        query: dict[str, str | int | float | bool] | None = None,
        body: bytes | None = None,
        headers: dict[str, str] | None = None,
        environment: str | None = None,
    ) -> Any:
        path = f"/v3/company/{realm_id}{company_path}"
        return self.request_bytes(
            method=method,
            path=path,
            query=query,
            body=body,
            headers=headers,
            environment=environment,
        )

    def request_json(
        self,
        *,
        method: str,
        path: str,
        query: dict[str, str | int | float | bool] | None = None,
        json_body: dict[str, Any] | list[Any] | None = None,
        headers: dict[str, str] | None = None,
        environment: str | None = None,
    ) -> Any:
        connection = self._get_valid_connection(environment)
        try:
            return self._perform_json_request(
                connection=connection,
                method=method,
                path=path,
                query=query,
                json_body=json_body,
                headers=headers,
            )
        except QuickbooksClientError as exc:
            if exc.status_code != 401:
                raise

        refreshed_connection = self._refresh_connection(connection)
        return self._perform_json_request(
            connection=refreshed_connection,
            method=method,
            path=path,
            query=query,
            json_body=json_body,
            headers=headers,
        )

    def request_bytes(
        self,
        *,
        method: str,
        path: str,
        query: dict[str, str | int | float | bool] | None = None,
        body: bytes | None = None,
        headers: dict[str, str] | None = None,
        environment: str | None = None,
    ) -> Any:
        connection = self._get_valid_connection(environment)
        try:
            return self._perform_raw_request(
                connection=connection,
                method=method,
                path=path,
                query=query,
                body=body,
                headers=headers,
            )
        except QuickbooksClientError as exc:
            if exc.status_code != 401:
                raise

        refreshed_connection = self._refresh_connection(connection)
        return self._perform_raw_request(
            connection=refreshed_connection,
            method=method,
            path=path,
            query=query,
            body=body,
            headers=headers,
        )

    def upload_company_file(
        self,
        *,
        realm_id: str,
        metadata: dict[str, Any],
        file_name: str,
        file_content: bytes,
        content_type: str,
    ) -> Any:
        boundary = _make_boundary()
        metadata_json = json.dumps(metadata).encode("utf-8")
        multipart_body = b"".join(
            [
                f"--{boundary}\r\n".encode("utf-8"),
                b'Content-Disposition: form-data; name="file_metadata_01"; filename="metadata.json"\r\n',
                b"Content-Type: application/json\r\n\r\n",
                metadata_json,
                b"\r\n",
                f"--{boundary}\r\n".encode("utf-8"),
                (
                    f'Content-Disposition: form-data; name="file_content_01"; '
                    f'filename="{file_name}"\r\n'
                ).encode("utf-8"),
                f"Content-Type: {content_type or 'application/octet-stream'}\r\n\r\n".encode(
                    "utf-8"
                ),
                file_content,
                b"\r\n",
                f"--{boundary}--\r\n".encode("utf-8"),
            ]
        )
        return self.request_company_bytes(
            method="POST",
            realm_id=realm_id,
            company_path="/upload",
            body=multipart_body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Accept": "application/json",
            },
        )

    def _get_valid_connection(self, environment: str | None = None) -> QuickbooksConnection:
        connection = self.get_active_connection(environment)
        try:
            return self._oauth_service.ensure_valid_access_token(
                db=self._db,
                connection=connection,
                connected_by_user_id=connection.connected_by_user_id,
            )
        except QuickbooksOAuthError as exc:
            self.last_intuit_tid = getattr(exc, "intuit_tid", None)
            raise QuickbooksClientError(
                "Unable to refresh QuickBooks access token.",
                status_code=exc.status_code,
                detail=exc.detail,
                intuit_tid=getattr(exc, "intuit_tid", None),
            ) from exc

    def _refresh_connection(
        self, connection: QuickbooksConnection
    ) -> QuickbooksConnection:
        try:
            token_payload = self._oauth_service.refresh_tokens(
                realm_id=connection.realm_id,
                refresh_token=self._decrypt_stored_token(connection.refresh_token),
                environment=connection.environment,
            )
            return self._oauth_service.upsert_connection(
                db=self._db,
                token_payload=token_payload,
                connected_by_user_id=connection.connected_by_user_id,
                environment=connection.environment,
            )
        except QuickbooksOAuthError as exc:
            self.last_intuit_tid = getattr(exc, "intuit_tid", None)
            raise QuickbooksClientError(
                "QuickBooks token refresh failed.",
                status_code=exc.status_code,
                detail=exc.detail,
                intuit_tid=getattr(exc, "intuit_tid", None),
            ) from exc

    def _perform_json_request(
        self,
        *,
        connection: QuickbooksConnection,
        method: str,
        path: str,
        query: dict[str, str | int | float | bool] | None,
        json_body: dict[str, Any] | list[Any] | None,
        headers: dict[str, str] | None,
    ) -> Any:
        url = self._build_url(connection=connection, path=path, query=query)
        payload: bytes | None = None
        access_token = self._decrypt_stored_token(connection.access_token)
        request_headers = {
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
        }
        if headers:
            request_headers.update(headers)

        if json_body is not None:
            payload = json.dumps(json_body).encode("utf-8")
            request_headers.setdefault("Content-Type", "application/json")

        req = request.Request(
            url,
            data=payload,
            headers=request_headers,
            method=method,
        )

        try:
            with self._urlopen(req, timeout=30) as response:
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
                connection=connection,
                method=method,
                url=url,
                error_type="HTTPError",
                error_message=f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                intuit_tid=intuit_tid,
                error_detail=detail,
                request_body=json_body,
                response_body=detail,
            )
            raise QuickbooksClientError(
                f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                detail=detail,
                intuit_tid=intuit_tid,
            ) from exc
        except error.URLError as exc:
            self.last_intuit_tid = None
            self._log_error(
                connection=connection,
                method=method,
                url=url,
                error_type="URLError",
                error_message="QuickBooks API request failed due to a network error.",
                error_detail=str(exc.reason),
                request_body=json_body,
            )
            raise QuickbooksClientError(
                "QuickBooks API request failed due to a network error.",
                detail=str(exc.reason),
            ) from exc

        if not raw_body:
            return None

        try:
            return json.loads(raw_body)
        except json.JSONDecodeError as exc:
            self._log_error(
                connection=connection,
                method=method,
                url=url,
                error_type="JSONDecodeError",
                error_message="QuickBooks API returned an invalid JSON response.",
                intuit_tid=self.last_intuit_tid,
                error_detail=raw_body,
                request_body=json_body,
                response_body=raw_body,
            )
            raise QuickbooksClientError(
                "QuickBooks API returned an invalid JSON response.",
                detail=raw_body,
                intuit_tid=self.last_intuit_tid,
            ) from exc

    def _perform_raw_request(
        self,
        *,
        connection: QuickbooksConnection,
        method: str,
        path: str,
        query: dict[str, str | int | float | bool] | None,
        body: bytes | None,
        headers: dict[str, str] | None,
    ) -> Any:
        url = self._build_url(connection=connection, path=path, query=query)
        access_token = self._decrypt_stored_token(connection.access_token)
        request_headers = {
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
        }
        if headers:
            request_headers.update(headers)

        req = request.Request(
            url,
            data=body,
            headers=request_headers,
            method=method,
        )

        try:
            with self._urlopen(req, timeout=30) as response:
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
                connection=connection,
                method=method,
                url=url,
                error_type="HTTPError",
                error_message=f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                intuit_tid=intuit_tid,
                error_detail=detail,
                response_body=detail,
            )
            raise QuickbooksClientError(
                f"QuickBooks API request failed with status {exc.code}.",
                status_code=exc.code,
                detail=detail,
                intuit_tid=intuit_tid,
            ) from exc
        except error.URLError as exc:
            self.last_intuit_tid = None
            self._log_error(
                connection=connection,
                method=method,
                url=url,
                error_type="URLError",
                error_message="QuickBooks API request failed due to a network error.",
                error_detail=str(exc.reason),
            )
            raise QuickbooksClientError(
                "QuickBooks API request failed due to a network error.",
                detail=str(exc.reason),
            ) from exc

        if not raw_body:
            return None

        try:
            return json.loads(raw_body)
        except json.JSONDecodeError as exc:
            self._log_error(
                connection=connection,
                method=method,
                url=url,
                error_type="JSONDecodeError",
                error_message="QuickBooks API returned an invalid JSON response.",
                intuit_tid=self.last_intuit_tid,
                error_detail=raw_body,
                response_body=raw_body,
            )
            raise QuickbooksClientError(
                "QuickBooks API returned an invalid JSON response.",
                detail=raw_body,
                intuit_tid=self.last_intuit_tid,
            ) from exc

    def _build_url(
        self,
        *,
        connection: QuickbooksConnection,
        path: str,
        query: dict[str, str | int | float | bool] | None,
    ) -> str:
        normalized_path = path if path.startswith("/") else f"/{path}"
        get_api_base_url = getattr(self._oauth_service, "get_api_base_url", None)
        if callable(get_api_base_url):
            base_url = get_api_base_url(connection.environment)
        else:
            base_url = self._oauth_service.api_base_url
        url = f"{base_url}{normalized_path}"
        if query:
            query_string = parse.urlencode(query)
            return f"{url}?{query_string}"
        return url

    def _decrypt_stored_token(self, token: str) -> str:
        try:
            return self._oauth_service.decrypt_stored_token(token)
        except QuickbooksOAuthError as exc:
            self.last_intuit_tid = getattr(exc, "intuit_tid", None)
            raise QuickbooksClientError(
                "Unable to decrypt stored QuickBooks token.",
                status_code=exc.status_code,
                detail=exc.detail,
                intuit_tid=getattr(exc, "intuit_tid", None),
            ) from exc

    def _log_error(
        self,
        *,
        connection: QuickbooksConnection,
        method: str,
        url: str,
        error_type: str,
        error_message: str,
        status_code: int | None = None,
        intuit_tid: str | None = None,
        error_detail: str | None = None,
        request_body: dict[str, Any] | list[Any] | None = None,
        response_body: str | bytes | dict[str, Any] | list[Any] | None = None,
    ) -> None:
        if self._api_log_service is None:
            return

        self._api_log_service.log_error(
            QuickbooksApiErrorLogData(
                api_area="qbo_accounting",
                method=method,
                url=url,
                realm_id=connection.realm_id,
                environment=connection.environment,
                error_type=error_type,
                error_message=error_message,
                status_code=status_code,
                intuit_tid=intuit_tid,
                error_detail=error_detail,
                request_body=request_body,
                response_body=response_body,
            )
        )

    @staticmethod
    def _extract_intuit_tid(headers: Any) -> str | None:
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

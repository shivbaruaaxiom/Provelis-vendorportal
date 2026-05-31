from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qs, urlparse

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.quickbooks_api_log import QuickbooksApiLog

logger = logging.getLogger(__name__)

MAX_TEXT_LENGTH = 12000
REDACTED = "[REDACTED]"
SENSITIVE_KEYS = {
    "authorization",
    "access_token",
    "refresh_token",
    "client_secret",
    "qb_client_secret",
    "token",
    "password",
    "secret",
    "taxidentifier",
    "tax_identifier",
}
QUERY_ENTITY_PATTERN = re.compile(r"\bfrom\s+([A-Za-z][A-Za-z0-9_]*)\b", re.IGNORECASE)


@dataclass(slots=True)
class QuickbooksApiErrorLogData:
    api_area: str
    method: str
    url: str
    error_type: str
    error_message: str
    realm_id: str | None = None
    environment: str | None = None
    operation: str | None = None
    status_code: int | None = None
    intuit_tid: str | None = None
    error_detail: str | None = None
    request_body: dict[str, Any] | list[Any] | None = None
    response_body: str | bytes | dict[str, Any] | list[Any] | None = None


class QuickbooksApiLogService:
    def __init__(self, *, session_factory: Callable[[], Session]) -> None:
        self._session_factory = session_factory

    def log_error(self, data: QuickbooksApiErrorLogData) -> None:
        path, query_string, qbo_entity = self._extract_url_parts(data.url)
        response_json, response_text = self._normalize_response_body(data.response_body)
        log_row = QuickbooksApiLog(
            realm_id=data.realm_id,
            environment=data.environment,
            api_area=data.api_area,
            operation=data.operation,
            method=data.method.upper(),
            url=self._truncate(data.url),
            path=path,
            query_string=query_string,
            qbo_entity=qbo_entity,
            status_code=data.status_code,
            intuit_tid=data.intuit_tid,
            success=False,
            error_type=self._truncate(data.error_type, 120),
            error_message=self._truncate(data.error_message),
            error_detail=self._truncate(data.error_detail),
            request_body_json=self._sanitize_json(data.request_body),
            response_body_json=response_json,
            response_body_text=response_text,
        )

        db = self._session_factory()
        try:
            db.add(log_row)
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            logger.exception("Failed to persist QuickBooks API error log.")
        finally:
            db.close()

    @classmethod
    def _extract_url_parts(cls, url: str) -> tuple[str | None, str | None, str | None]:
        parsed = urlparse(url)
        path = parsed.path or None
        query_string = parsed.query or None
        qbo_entity: str | None = None

        query_values = parse_qs(parsed.query).get("query", [])
        if query_values:
            match = QUERY_ENTITY_PATTERN.search(query_values[0])
            if match:
                qbo_entity = match.group(1)

        if qbo_entity is None and path:
            path_parts = [part for part in path.split("/") if part]
            if len(path_parts) >= 4 and path_parts[:2] == ["v3", "company"]:
                endpoint = path_parts[3]
                qbo_entity = {
                    "bill": "Bill",
                    "billpayment": "BillPayment",
                    "companyinfo": "CompanyInfo",
                    "item": "Item",
                    "purchaseorder": "PurchaseOrder",
                    "query": "Query",
                    "upload": "Attachable",
                    "vendor": "Vendor",
                }.get(endpoint.lower())

        return cls._truncate(path), cls._truncate(query_string), qbo_entity

    @classmethod
    def _normalize_response_body(
        cls,
        response_body: str | bytes | dict[str, Any] | list[Any] | None,
    ) -> tuple[dict[str, Any] | list[Any] | None, str | None]:
        if response_body is None:
            return None, None
        if isinstance(response_body, (dict, list)):
            return cls._sanitize_json(response_body), None
        if isinstance(response_body, bytes):
            text_body = response_body.decode("utf-8", errors="replace")
        else:
            text_body = str(response_body)

        try:
            parsed = json.loads(text_body)
        except json.JSONDecodeError:
            return None, cls._truncate(text_body)

        if isinstance(parsed, (dict, list)):
            return cls._sanitize_json(parsed), None
        return None, cls._truncate(text_body)

    @classmethod
    def _sanitize_json(cls, value: Any) -> Any:
        if isinstance(value, dict):
            sanitized: dict[str, Any] = {}
            for key, item in value.items():
                if cls._is_sensitive_key(str(key)):
                    sanitized[key] = REDACTED
                else:
                    sanitized[key] = cls._sanitize_json(item)
            return sanitized
        if isinstance(value, list):
            return [cls._sanitize_json(item) for item in value]
        if isinstance(value, str):
            return cls._truncate(value)
        return value

    @staticmethod
    def _is_sensitive_key(key: str) -> bool:
        normalized = key.lower().replace("-", "_")
        normalized_compact = normalized.replace("_", "")
        return normalized in SENSITIVE_KEYS or normalized_compact in SENSITIVE_KEYS

    @staticmethod
    def _truncate(value: object, max_length: int = MAX_TEXT_LENGTH) -> str | None:
        if value is None:
            return None
        text = str(value)
        if len(text) <= max_length:
            return text
        return text[: max_length - 15] + "...[truncated]"

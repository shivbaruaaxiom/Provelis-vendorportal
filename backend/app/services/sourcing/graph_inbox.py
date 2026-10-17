"""Synchronous Microsoft Graph inbox reader for vendor-reply ingestion.

Reuses the same Azure app credentials the portal already uses to *send* mail
(AZURE_TENANT_ID / CLIENT_ID / CLIENT_SECRET). The app additionally needs the
**Mail.Read** application permission on the target mailbox.
"""

from __future__ import annotations

import base64
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from urllib.parse import quote, urlencode

import httpx

from app.core.config import Settings
from app.services.sourcing.text_utils import strip_html

logger = logging.getLogger(__name__)


class GraphInboxError(RuntimeError):
    pass


@dataclass(slots=True)
class GraphMessage:
    id: str
    conversation_id: str | None
    subject: str | None
    from_address: str | None
    from_name: str | None
    body_text: str
    has_attachments: bool
    received_at: datetime | None
    headers: dict[str, str] = field(default_factory=dict)


@dataclass(slots=True)
class GraphAttachment:
    id: str
    name: str
    content_type: str
    size_bytes: int
    content_bytes: bytes


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


class GraphInboxClient:
    def __init__(self, settings: Settings, *, timeout: float = 30.0) -> None:
        self._settings = settings
        self._base = settings.graph_api_base_url.rstrip("/")
        self._token: str | None = None
        self._token_expires_at: datetime | None = None
        self._client = httpx.Client(timeout=timeout)

    @property
    def is_configured(self) -> bool:
        s = self._settings
        return bool(
            s.azure_tenant_id.strip()
            and s.azure_client_id.strip()
            and s.azure_client_secret.strip()
            and s.resolved_sourcing_reply_inbox_upn
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "GraphInboxClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- auth ---------------------------------------------------------------

    def _access_token(self) -> str:
        now = datetime.now(timezone.utc)
        if self._token and self._token_expires_at and now < self._token_expires_at:
            return self._token

        url = (
            f"https://login.microsoftonline.com/"
            f"{self._settings.azure_tenant_id.strip()}/oauth2/v2.0/token"
        )
        data = urlencode(
            {
                "client_id": self._settings.azure_client_id,
                "client_secret": self._settings.azure_client_secret,
                "scope": self._settings.graph_scope,
                "grant_type": "client_credentials",
            }
        )
        try:
            resp = self._client.post(
                url, content=data, headers={"Content-Type": "application/x-www-form-urlencoded"}
            )
            resp.raise_for_status()
            payload = resp.json()
        except httpx.HTTPError as exc:
            raise GraphInboxError(f"Graph token request failed: {exc}") from exc

        token = str(payload.get("access_token", "")).strip()
        expires_in = int(payload.get("expires_in", 0) or 0)
        if not token:
            raise GraphInboxError("Graph token response had no access_token.")
        from datetime import timedelta

        self._token = token
        self._token_expires_at = now + timedelta(seconds=max(60, expires_in - 60))
        return token

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._access_token()}", "Accept": "application/json"}

    # -- inbox --------------------------------------------------------------

    def list_inbox_messages(
        self, mailbox_upn: str, *, since: datetime | None = None, top: int = 50
    ) -> list[GraphMessage]:
        mailbox = quote(mailbox_upn, safe="")
        params = {
            "$top": str(top),
            "$orderby": "receivedDateTime desc",
            "$select": (
                "id,conversationId,subject,from,bodyPreview,body,hasAttachments,"
                "receivedDateTime,internetMessageHeaders"
            ),
        }
        if since is not None:
            iso = since.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            params["$filter"] = f"receivedDateTime ge {iso}"

        url = f"{self._base}/users/{mailbox}/mailFolders/Inbox/messages?{urlencode(params)}"
        try:
            resp = self._client.get(url, headers=self._headers())
            resp.raise_for_status()
            payload = resp.json()
        except httpx.HTTPError as exc:
            raise GraphInboxError(f"Graph list messages failed: {exc}") from exc

        return [self._to_message(item) for item in payload.get("value", [])]

    def get_attachments(self, mailbox_upn: str, message_id: str) -> list[GraphAttachment]:
        mailbox = quote(mailbox_upn, safe="")
        mid = quote(message_id, safe="")
        url = f"{self._base}/users/{mailbox}/messages/{mid}/attachments"
        try:
            resp = self._client.get(url, headers=self._headers())
            resp.raise_for_status()
            payload = resp.json()
        except httpx.HTTPError as exc:
            raise GraphInboxError(f"Graph get attachments failed: {exc}") from exc

        out: list[GraphAttachment] = []
        for item in payload.get("value", []):
            if item.get("@odata.type") != "#microsoft.graph.fileAttachment":
                continue
            raw = item.get("contentBytes")
            try:
                content = base64.b64decode(raw) if raw else b""
            except (ValueError, TypeError):
                content = b""
            out.append(
                GraphAttachment(
                    id=str(item.get("id") or ""),
                    name=str(item.get("name") or "attachment"),
                    content_type=str(item.get("contentType") or "application/octet-stream"),
                    size_bytes=int(item.get("size") or len(content)),
                    content_bytes=content,
                )
            )
        return out

    # -- mapping ------------------------------------------------------------

    @staticmethod
    def _to_message(item: dict) -> GraphMessage:
        body = item.get("body") or {}
        content = body.get("content") or ""
        if (body.get("contentType") or "").lower() == "html":
            body_text = strip_html(content)
        else:
            body_text = content
        if not body_text:
            body_text = item.get("bodyPreview") or ""

        sender = ((item.get("from") or {}).get("emailAddress")) or {}
        headers = {
            str(h.get("name", "")).lower(): str(h.get("value", ""))
            for h in (item.get("internetMessageHeaders") or [])
        }
        return GraphMessage(
            id=str(item.get("id") or ""),
            conversation_id=item.get("conversationId"),
            subject=item.get("subject"),
            from_address=(sender.get("address") or None),
            from_name=(sender.get("name") or None),
            body_text=body_text,
            has_attachments=bool(item.get("hasAttachments")),
            received_at=_parse_dt(item.get("receivedDateTime")),
            headers=headers,
        )

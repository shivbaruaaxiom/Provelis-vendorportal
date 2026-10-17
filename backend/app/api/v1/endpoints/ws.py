from __future__ import annotations

import asyncio
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.security import JWTError, decode_ws_ticket
from app.db.session import get_db_session
from app.models.enums import VendorStatus
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser
from app.services.auth_sessions import AuthSessionError, AuthSessionService
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)
router = APIRouter()

# WebSocket close codes (RFC 6455 + app-specific 4xxx range).
_WS_CLOSE_UNAUTHORIZED = 4001
_WS_CLOSE_CONNECTION_LIMIT = 4002
_WS_CLOSE_GOING_AWAY = 1001
_WS_CLOSE_MESSAGE_TOO_BIG = 1009


async def _serve_notifications(
    websocket: WebSocket,
    *,
    channel: str,
    user_key: str,
) -> None:
    """Register the socket and run the receive loop with DoS guards.

    Guards: a per-user connection cap (enforced by the manager), an idle
    receive timeout so dead/abandoned sockets are reaped, and an inbound
    message-size limit so a client cannot flood memory with a huge frame.
    """
    settings = get_settings()
    accepted = await ws_manager.connect(channel, websocket, user_key=user_key)
    if not accepted:
        await websocket.close(code=_WS_CLOSE_CONNECTION_LIMIT)
        return

    try:
        while True:
            try:
                text = await asyncio.wait_for(
                    websocket.receive_text(),
                    timeout=settings.ws_receive_timeout_seconds,
                )
            except asyncio.TimeoutError:
                await websocket.close(code=_WS_CLOSE_GOING_AWAY)
                break
            if len(text.encode("utf-8")) > settings.ws_max_message_bytes:
                await websocket.close(code=_WS_CLOSE_MESSAGE_TOO_BIG)
                break
            if text == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(channel, websocket, user_key=user_key)


@router.websocket("/ws/vendor/notifications")
async def vendor_notifications_ws(
    websocket: WebSocket,
    ticket: str = Query(...),
    db: Session = Depends(get_db_session),
) -> None:
    """WebSocket endpoint vendors connect to for real-time ticket notifications.

    Authentication is via a short-lived audience-scoped ticket JWT (minted by
    ``POST /auth/ws-ticket``) passed as the ``ticket`` query parameter.
    """
    try:
        payload = decode_ws_ticket(ticket)
        # Ensure the parent session is still active (catches logout/revocation
        # mid-ticket-window).
        AuthSessionService(db=db).validate_session_active(
            session_jti=payload.get("jti"),
            user_type=payload.get("user_type"),
            user_id=payload.get("user_id"),
        )
        if payload.get("user_type") != "vendor":
            await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
            return
        user_id = UUID(str(payload["user_id"]))
    except (JWTError, AuthSessionError, KeyError, ValueError):
        await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
        return

    user = (
        db.query(VendorUser)
        .options(joinedload(VendorUser.vendor))
        .filter(VendorUser.user_id == user_id)
        .first()
    )
    if user is None or not user.is_active or user.vendor.status != VendorStatus.ACTIVE:
        await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
        return

    await _serve_notifications(
        websocket,
        channel=f"vendor:{user.vendor_id}",
        user_key=f"vendor:{user.user_id}",
    )


@router.websocket("/ws/internal/notifications")
async def internal_notifications_ws(
    websocket: WebSocket,
    ticket: str = Query(...),
    db: Session = Depends(get_db_session),
) -> None:
    """WebSocket endpoint internal (Axiom) users connect to for real-time ticket notifications."""
    try:
        payload = decode_ws_ticket(ticket)
        AuthSessionService(db=db).validate_session_active(
            session_jti=payload.get("jti"),
            user_type=payload.get("user_type"),
            user_id=payload.get("user_id"),
        )
        if payload.get("user_type") not in (None, "internal"):
            await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
            return
        user_id = UUID(str(payload["user_id"]))
    except (JWTError, AuthSessionError, KeyError, ValueError):
        await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
        return

    user = db.get(InternalUser, user_id)
    if user is None or not user.is_active:
        await websocket.close(code=_WS_CLOSE_UNAUTHORIZED)
        return

    await _serve_notifications(
        websocket,
        channel="internal",
        user_key=f"internal:{user_id}",
    )

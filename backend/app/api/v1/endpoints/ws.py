from __future__ import annotations

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session, joinedload

from app.core.security import JWTError, decode_ws_ticket
from app.db.session import get_db_session
from app.models.enums import VendorStatus
from app.models.internal_user import InternalUser
from app.models.vendor_user import VendorUser
from app.services.auth_sessions import AuthSessionError, AuthSessionService
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)
router = APIRouter()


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
            await websocket.close(code=4001)
            return
        user_id = UUID(str(payload["user_id"]))
    except (JWTError, AuthSessionError, KeyError, ValueError):
        await websocket.close(code=4001)
        return

    user = (
        db.query(VendorUser)
        .options(joinedload(VendorUser.vendor))
        .filter(VendorUser.user_id == user_id)
        .first()
    )
    if user is None or not user.is_active or user.vendor.status != VendorStatus.ACTIVE:
        await websocket.close(code=4001)
        return

    channel = f"vendor:{user.vendor_id}"
    await ws_manager.connect(channel, websocket)
    try:
        # Keep the connection open; respond to client-side pings.
        while True:
            text = await websocket.receive_text()
            if text == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(channel, websocket)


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
            await websocket.close(code=4001)
            return
        user_id = UUID(str(payload["user_id"]))
    except (JWTError, AuthSessionError, KeyError, ValueError):
        await websocket.close(code=4001)
        return

    user = db.get(InternalUser, user_id)
    if user is None or not user.is_active:
        await websocket.close(code=4001)
        return

    channel = "internal"
    await ws_manager.connect(channel, websocket)
    try:
        while True:
            text = await websocket.receive_text()
            if text == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(channel, websocket)

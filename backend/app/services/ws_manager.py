from __future__ import annotations

import logging
from collections import defaultdict

from fastapi import WebSocket

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Maintains active WebSocket connections keyed by named channels.

    Also enforces a per-user concurrent-connection cap so a single
    authenticated identity cannot exhaust sockets/file descriptors by opening
    an unbounded number of connections.
    """

    def __init__(self, *, max_connections_per_user: int) -> None:
        self._connections: dict[str, list[WebSocket]] = defaultdict(list)
        # Concurrent connection count per user identity (independent of channel,
        # since several users share a channel e.g. "internal").
        self._user_counts: dict[str, int] = defaultdict(int)
        self._max_connections_per_user = max_connections_per_user

    async def connect(
        self, channel: str, websocket: WebSocket, *, user_key: str
    ) -> bool:
        """Accept and register a connection. Returns ``False`` (without
        accepting) if the user is already at their concurrent-connection cap."""
        if self._user_counts[user_key] >= self._max_connections_per_user:
            logger.warning(
                "WS connection cap reached: user=%s max=%d",
                user_key,
                self._max_connections_per_user,
            )
            return False
        await websocket.accept()
        self._connections[channel].append(websocket)
        self._user_counts[user_key] += 1
        logger.debug(
            "WS connected: channel=%s active=%d",
            channel,
            len(self._connections[channel]),
        )
        return True

    def disconnect(
        self, channel: str, websocket: WebSocket, *, user_key: str
    ) -> None:
        try:
            self._connections[channel].remove(websocket)
        except ValueError:
            pass
        else:
            remaining = self._user_counts.get(user_key, 0) - 1
            if remaining > 0:
                self._user_counts[user_key] = remaining
            else:
                self._user_counts.pop(user_key, None)
        logger.debug("WS disconnected: channel=%s", channel)

    async def broadcast(self, channel: str, data: dict) -> None:
        """Send a JSON payload to every socket on *channel*. Dead sockets are pruned."""
        dead: list[WebSocket] = []
        for ws in list(self._connections.get(channel, [])):
            try:
                await ws.send_json(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            try:
                self._connections[channel].remove(ws)
            except ValueError:
                pass


# Module-level singleton shared across all requests in a single process.
ws_manager = WebSocketManager(
    max_connections_per_user=get_settings().ws_max_connections_per_user,
)

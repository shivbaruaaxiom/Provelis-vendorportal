from __future__ import annotations

import logging
from collections import defaultdict

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Maintains active WebSocket connections keyed by named channels."""

    def __init__(self) -> None:
        self._connections: dict[str, list[WebSocket]] = defaultdict(list)

    async def connect(self, channel: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[channel].append(websocket)
        logger.debug(
            "WS connected: channel=%s active=%d",
            channel,
            len(self._connections[channel]),
        )

    def disconnect(self, channel: str, websocket: WebSocket) -> None:
        try:
            self._connections[channel].remove(websocket)
        except ValueError:
            pass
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
ws_manager = WebSocketManager()

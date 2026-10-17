"""HTTP-layer hardening: client-IP resolution, request body size limit,
a dependency-free global rate limiter, and security response headers.

These complement the stricter DB-backed auth throttles in
``app.services.auth_rate_limits`` — that layer protects credential endpoints
per email/IP, while the global limiter here puts a coarse ceiling on every
HTTP route so no single client can flood the API.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import Settings


def get_client_ip(request: Request, *, trusted_proxy_count: int) -> str:
    """Resolve the originating client IP, resistant to ``X-Forwarded-For`` spoofing.

    Only trust XFF when the app is actually behind ``trusted_proxy_count``
    reverse proxies. We then take the address that sits just left of those
    trusted hops (right-to-left), so values an attacker prepended to the header
    are ignored. With ``trusted_proxy_count == 0`` the header is disregarded
    entirely and the real socket peer is used.
    """
    if trusted_proxy_count > 0:
        forwarded_for = request.headers.get("x-forwarded-for", "")
        if forwarded_for:
            hops = [hop.strip() for hop in forwarded_for.split(",") if hop.strip()]
            if hops:
                index = max(0, len(hops) - trusted_proxy_count)
                index = min(index, len(hops) - 1)
                return hops[index]
    return request.client.host if request.client else ""


class RequestBodySizeLimitMiddleware(BaseHTTPMiddleware):
    """Reject requests whose advertised ``Content-Length`` exceeds the cap.

    Bounds memory-exhaustion DoS from oversized bodies before any handler reads
    them. Per-file/per-attachment limits still apply downstream; this is the
    coarse whole-request ceiling.
    """

    def __init__(self, app, *, max_body_bytes: int) -> None:
        super().__init__(app)
        self._max_body_bytes = max_body_bytes

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                declared = int(content_length)
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={"detail": "Invalid Content-Length header."},
                )
            if declared > self._max_body_bytes:
                return JSONResponse(
                    status_code=413,
                    content={"detail": "Request body too large."},
                )
        return await call_next(request)


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Coarse global fixed-window per-client-IP rate limiter (in-process).

    State is per worker process; behind multiple gunicorn workers the effective
    limit is roughly ``workers * max_requests`` per window — intentionally a
    blunt ceiling, not a precise quota. WebSocket connections bypass this
    middleware (they are not HTTP scope). OPTIONS preflight and health checks
    are exempt so probes and CORS are never throttled.
    """

    def __init__(
        self,
        app,
        *,
        max_requests: int,
        window_seconds: int,
        trusted_proxy_count: int,
    ) -> None:
        super().__init__(app)
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._trusted_proxy_count = trusted_proxy_count
        self._lock = threading.Lock()
        # (ip, window_index) -> count
        self._counters: dict[tuple[str, int], int] = defaultdict(int)
        self._last_cleanup_window = 0

    def _is_exempt(self, request: Request) -> bool:
        if request.method == "OPTIONS":
            return True
        return request.url.path.rstrip("/").endswith("/health")

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        if self._is_exempt(request):
            return await call_next(request)

        client_ip = get_client_ip(
            request, trusted_proxy_count=self._trusted_proxy_count
        )
        if not client_ip:
            return await call_next(request)

        now = time.time()
        window_index = int(now // self._window_seconds)
        retry_after = self._window_seconds - int(now % self._window_seconds)

        with self._lock:
            if window_index != self._last_cleanup_window:
                # Drop counters from windows that have rolled over.
                stale = [key for key in self._counters if key[1] != window_index]
                for key in stale:
                    del self._counters[key]
                self._last_cleanup_window = window_index

            key = (client_ip, window_index)
            count = self._counters[key] + 1
            self._counters[key] = count
            over_limit = count > self._max_requests

        if over_limit:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please slow down."},
                headers={"Retry-After": str(max(1, retry_after))},
            )
        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach defensive response headers to every HTTP response."""

    def __init__(self, app, *, enable_hsts: bool) -> None:
        super().__init__(app)
        self._enable_hsts = enable_hsts

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        response = await call_next(request)
        headers = response.headers
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "no-referrer")
        headers.setdefault(
            "Permissions-Policy",
            "geolocation=(), microphone=(), camera=()",
        )
        # The API serves JSON, not a browsing context, so a tight CSP is safe
        # and blocks the Swagger/Redoc HTML from loading anything if exposed.
        headers.setdefault(
            "Content-Security-Policy",
            "default-src 'none'; frame-ancestors 'none'",
        )
        if self._enable_hsts:
            headers.setdefault(
                "Strict-Transport-Security",
                "max-age=63072000; includeSubDomains",
            )
        return response


def install_http_security_middleware(app, *, settings: Settings) -> None:
    """Wire the hardening middleware onto *app* in a sensible order.

    Starlette runs middleware outermost-first in reverse registration order, so
    we add the rate limiter last to make it the first gate a request hits.
    """
    if settings.security_headers_enabled:
        app.add_middleware(
            SecurityHeadersMiddleware,
            enable_hsts=settings.environment in ("staging", "production"),
        )
    app.add_middleware(
        RequestBodySizeLimitMiddleware,
        max_body_bytes=settings.max_request_body_bytes,
    )
    if settings.rate_limit_enabled:
        app.add_middleware(
            RateLimitMiddleware,
            max_requests=settings.rate_limit_max_requests,
            window_seconds=settings.rate_limit_window_seconds,
            trusted_proxy_count=settings.trusted_proxy_count,
        )

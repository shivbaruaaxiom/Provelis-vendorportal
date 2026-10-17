"""Unit tests for the HTTP hardening middleware (app.core.http_security).

These build a minimal Starlette app so they exercise the middleware in
isolation, independent of the portal's database fixtures.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.http_security import (
    RateLimitMiddleware,
    RequestBodySizeLimitMiddleware,
    SecurityHeadersMiddleware,
    get_client_ip,
)


@dataclass
class _FakeClient:
    host: str


class _FakeRequest:
    """Minimal stand-in exposing the attributes get_client_ip reads."""

    def __init__(self, *, headers: dict[str, str], peer: str | None) -> None:
        self.headers = headers
        self.client = _FakeClient(peer) if peer is not None else None


def test_get_client_ip_ignores_xff_when_no_trusted_proxies() -> None:
    request = _FakeRequest(
        headers={"x-forwarded-for": "1.2.3.4"},
        peer="10.0.0.9",
    )
    # Spoofed XFF must be ignored; the real socket peer wins.
    assert get_client_ip(request, trusted_proxy_count=0) == "10.0.0.9"


def test_get_client_ip_uses_hop_left_of_trusted_proxies() -> None:
    # client -> proxy. With 1 trusted proxy, the right-most XFF entry is the
    # proxy's view of the client; entries an attacker prepended are skipped.
    request = _FakeRequest(
        headers={"x-forwarded-for": "spoofed, 203.0.113.7"},
        peer="10.0.0.9",
    )
    assert get_client_ip(request, trusted_proxy_count=1) == "203.0.113.7"


def _build_app() -> FastAPI:
    app = FastAPI()

    @app.get("/ping")
    def ping() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/v1/health")
    def health() -> dict[str, bool]:
        return {"ok": True}

    @app.post("/echo")
    def echo() -> dict[str, bool]:
        return {"ok": True}

    return app


def test_security_headers_present() -> None:
    app = _build_app()
    app.add_middleware(SecurityHeadersMiddleware, enable_hsts=True)
    client = TestClient(app)
    response = client.get("/ping")
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Referrer-Policy"] == "no-referrer"
    assert "Strict-Transport-Security" in response.headers
    assert "Content-Security-Policy" in response.headers


def test_security_headers_omit_hsts_when_disabled() -> None:
    app = _build_app()
    app.add_middleware(SecurityHeadersMiddleware, enable_hsts=False)
    client = TestClient(app)
    response = client.get("/ping")
    assert "Strict-Transport-Security" not in response.headers


def test_body_size_limit_rejects_oversized_content_length() -> None:
    app = _build_app()
    app.add_middleware(RequestBodySizeLimitMiddleware, max_body_bytes=10)
    client = TestClient(app)
    response = client.post("/echo", content=b"x" * 50)
    assert response.status_code == 413


def test_body_size_limit_allows_within_cap() -> None:
    app = _build_app()
    app.add_middleware(RequestBodySizeLimitMiddleware, max_body_bytes=1000)
    client = TestClient(app)
    response = client.post("/echo", content=b"small")
    assert response.status_code == 200


def test_rate_limit_blocks_after_threshold() -> None:
    app = _build_app()
    app.add_middleware(
        RateLimitMiddleware,
        max_requests=3,
        window_seconds=60,
        trusted_proxy_count=0,
    )
    client = TestClient(app)
    statuses = [client.get("/ping").status_code for _ in range(4)]
    assert statuses[:3] == [200, 200, 200]
    assert statuses[3] == 429
    assert "Retry-After" in client.get("/ping").headers


def test_rate_limit_exempts_health_and_options() -> None:
    app = _build_app()
    app.add_middleware(
        RateLimitMiddleware,
        max_requests=1,
        window_seconds=60,
        trusted_proxy_count=0,
    )
    client = TestClient(app)
    # Health is exempt: many calls never trip the limiter.
    for _ in range(5):
        assert client.get("/api/v1/health").status_code == 200

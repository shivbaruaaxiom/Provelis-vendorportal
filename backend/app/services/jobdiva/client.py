"""Synchronous, region-aware JobDiva API client.

Matches the vendor-portal house style (sync ``httpx.Client`` + sync SQLAlchemy
sessions). One client instance is bound to a single region; it authenticates
lazily, caches the token, and re-authenticates once on a 401.

The client only talks HTTP and returns parsed JSON (lists/dicts) — it has no
knowledge of the database. Mapping to model rows lives in ``mappers.py`` and
persistence in ``sync.py``.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import Settings
from app.services.jobdiva import endpoints
from app.services.jobdiva.regions import Region, RegionCredentials, resolve_credentials

logger = logging.getLogger(__name__)


class JobDivaError(RuntimeError):
    """Raised when a JobDiva request cannot be completed."""


class JobDivaClient:
    """HTTP client bound to a single JobDiva region."""

    def __init__(
        self,
        region: "str | Region",
        settings: Settings | None = None,
        *,
        timeout: float = 120.0,
    ) -> None:
        self.credentials: RegionCredentials = resolve_credentials(region, settings)
        self.region: Region = self.credentials.region

        if not self.credentials.base_url:
            raise JobDivaError("JOB_DIVA_BASE is not configured.")
        if not self.credentials.is_complete:
            raise JobDivaError(
                f"JobDiva credentials for region {self.region.value} are incomplete."
            )

        self._base_url = self.credentials.base_url.rstrip("/")
        self._token: str | None = None
        self._client = httpx.Client(
            timeout=httpx.Timeout(connect=10.0, read=timeout, write=30.0, pool=30.0),
            limits=httpx.Limits(max_keepalive_connections=5, max_connections=10),
        )

    # -- lifecycle ----------------------------------------------------------

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "JobDivaClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- auth ---------------------------------------------------------------

    def authenticate(self) -> str:
        """Acquire and cache a session token for this region."""
        url = f"{self._base_url}{endpoints.AUTHENTICATE}"
        logger.info("JobDiva[%s]: authenticating", self.region.value)
        try:
            response = self._client.get(url, params=self.credentials.auth_params())
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise JobDivaError(
                f"JobDiva authentication failed for {self.region.value}: {exc}"
            ) from exc

        token = response.text.strip()
        if not token:
            raise JobDivaError(
                f"JobDiva returned an empty token for region {self.region.value}."
            )
        self._token = token
        return token

    # -- request core -------------------------------------------------------

    def _request(
        self,
        endpoint: str,
        method: str = "GET",
        json_body: dict[str, Any] | None = None,
        *,
        _retry_auth: bool = True,
    ) -> Any:
        if not self._token:
            self.authenticate()

        url = f"{self._base_url}{endpoint}"
        headers = {"Content-Type": "application/json", "Authorization": self._token or ""}
        logger.info("JobDiva[%s]: %s %s", self.region.value, method, endpoint)

        try:
            if method.upper() == "GET":
                response = self._client.get(url, headers=headers)
            elif method.upper() == "POST":
                response = self._client.post(url, headers=headers, json=json_body)
            else:
                raise JobDivaError(f"Unsupported HTTP method: {method}")
        except httpx.RequestError as exc:
            raise JobDivaError(f"JobDiva request error for {endpoint}: {exc}") from exc

        # Token expired — re-auth once and retry.
        if response.status_code == 401 and _retry_auth:
            logger.warning("JobDiva[%s]: 401, re-authenticating", self.region.value)
            self.authenticate()
            return self._request(endpoint, method, json_body, _retry_auth=False)

        if not response.is_success:
            raise JobDivaError(
                f"JobDiva {endpoint} returned HTTP {response.status_code}: "
                f"{response.text[:500]}"
            )

        try:
            return response.json()
        except ValueError:
            return response.text

    def _as_list(self, payload: Any) -> list[dict[str, Any]]:
        """Normalise JobDiva's varied envelopes into a flat list of records.

        JobDiva returns either a bare list of records, or a wrapper of the form
        ``{"message": ..., "data": [...]}``. When a request exceeds a limit
        (e.g. the BI date-window cap) the wrapper's ``data`` is NOT a list — it
        is an error/message payload. In that case we must return an empty list,
        never the envelope itself (which would be stored as a junk record).
        """
        if payload is None:
            return []
        if isinstance(payload, list):
            return [r for r in payload if isinstance(r, dict)]
        if isinstance(payload, dict):
            # Wrapper present: trust `data` only when it is a list.
            if "data" in payload or "message" in payload:
                inner = payload.get("data")
                if isinstance(inner, list):
                    return [r for r in inner if isinstance(r, dict)]
                logger.warning(
                    "JobDiva[%s]: non-list envelope (message=%r); treating as empty.",
                    self.region.value,
                    str(payload.get("message"))[:200],
                )
                return []
            # No wrapper keys: treat as a single record (e.g. JobDetail).
            return [payload]
        return []

    # -- endpoints (Tier 1 read) -------------------------------------------

    def fetch_open_jobs(self) -> list[dict[str, Any]]:
        """All open job orders for this region (/bi/OpenJobsList)."""
        return self._as_list(self._request(endpoints.OPEN_JOBS_LIST, "GET"))

    def fetch_job_detail(self, job_id: str) -> dict[str, Any] | None:
        """Full detail for one job order (/bi/JobDetail)."""
        records = self._as_list(self._request(endpoints.job_detail(job_id), "GET"))
        return records[0] if records else None

    def fetch_submittal_interview_hire_activity(
        self, from_date: str, to_date: str
    ) -> list[dict[str, Any]]:
        """Pipeline activity within a date window.

        Dates are JobDiva-formatted strings (e.g. ``MM/DD/YYYY HH:MM:SS``).
        """
        endpoint = endpoints.submittal_interview_hire_activity(from_date, to_date)
        return self._as_list(self._request(endpoint, "GET"))

    # -- write operations (manual push) ------------------------------------

    def create_candidate(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Create a candidate in JobDiva. Returns the raw response dict."""
        result = self._request(endpoints.CANDIDATE_CREATE, "POST", payload)
        return result if isinstance(result, dict) else {"raw": result}

    def fetch_job_customer_id(self, job_id: str) -> str | None:
        """Read CUSTOMERID for a job (required as submit2id on a submittal)."""
        records = self._as_list(self._request(endpoints.jobs_detail(job_id), "GET"))
        if not records:
            return None
        row = records[0]
        cid = row.get("CUSTOMERID") or row.get("customerId") or row.get("customerid")
        return str(cid) if cid not in (None, "") else None

    def create_submittal(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Create a submittal (attach candidate to a job order)."""
        result = self._request(endpoints.CREATE_SUBMITTAL, "POST", payload)
        return result if isinstance(result, dict) else {"raw": result}

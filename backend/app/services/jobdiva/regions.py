"""Region handling for the JobDiva integration.

JobDiva is operated as two fully independent environments — USA and INDIA —
each with its own client id / username / password. Every synced record carries
its ``region`` so jobs and activities are always attributable to the
environment they came from.

Credential resolution is centralised here so the client never reads env vars
directly; it asks for a region's credentials and gets a typed object back.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from app.core.config import Settings, get_settings


class Region(str, Enum):
    """Supported JobDiva environments."""

    USA = "USA"
    INDIA = "INDIA"

    @classmethod
    def parse(cls, value: "str | Region") -> "Region":
        if isinstance(value, Region):
            return value
        normalized = str(value).strip().upper()
        try:
            return cls(normalized)
        except ValueError as exc:  # pragma: no cover - defensive
            raise ValueError(
                f"Invalid JobDiva region: {value!r}. Must be one of "
                f"{', '.join(r.value for r in cls)}."
            ) from exc


@dataclass(frozen=True)
class RegionCredentials:
    """Resolved credentials + base URL for a single JobDiva region."""

    region: Region
    base_url: str
    client_id: str
    username: str
    password: str

    @property
    def is_complete(self) -> bool:
        return all([self.base_url, self.client_id, self.username, self.password])

    def auth_params(self) -> dict[str, str]:
        """Query params for the /authenticate call."""
        return {
            "clientid": self.client_id,
            "username": self.username,
            "password": self.password,
        }


def resolve_credentials(
    region: "str | Region",
    settings: Settings | None = None,
) -> RegionCredentials:
    """Build the credential object for a region from application settings."""

    settings = settings or get_settings()
    region = Region.parse(region)

    if region is Region.USA:
        creds = RegionCredentials(
            region=region,
            base_url=settings.job_diva_base.strip(),
            client_id=settings.job_diva_client_id_usa.strip(),
            username=settings.job_diva_username_usa.strip(),
            password=settings.job_diva_password_usa,
        )
    else:  # Region.INDIA
        creds = RegionCredentials(
            region=region,
            base_url=settings.job_diva_base.strip(),
            client_id=settings.job_diva_client_id_india.strip(),
            username=settings.job_diva_username_india.strip(),
            password=settings.job_diva_password_india,
        )

    return creds


def configured_regions(settings: Settings | None = None) -> list[Region]:
    """Return the regions that have complete credentials configured."""

    settings = settings or get_settings()
    return [
        region
        for region in Region
        if resolve_credentials(region, settings).is_complete
    ]

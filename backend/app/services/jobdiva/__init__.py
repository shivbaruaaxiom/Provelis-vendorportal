"""JobDiva integration package.

Modular, region-aware integration with JobDiva for candidate sourcing:

    regions    -- Region enum + per-region credential resolution
    endpoints  -- centralised JobDiva endpoint paths
    utils      -- defensive parsing helpers for JobDiva responses
    client     -- synchronous, region-bound HTTP client (JobDivaClient)
    mappers    -- raw JSON -> model-column dicts
    sync       -- synchronization processes (JobDivaSyncService)

Designed to scale as more JobDiva endpoints and sync workflows are added.
"""

from app.services.jobdiva.client import JobDivaClient, JobDivaError
from app.services.jobdiva.regions import (
    Region,
    RegionCredentials,
    configured_regions,
    resolve_credentials,
)
from app.services.jobdiva.sync import JobDivaSyncService, SyncSummary

__all__ = [
    "JobDivaClient",
    "JobDivaError",
    "JobDivaSyncService",
    "Region",
    "RegionCredentials",
    "SyncSummary",
    "configured_regions",
    "resolve_credentials",
]

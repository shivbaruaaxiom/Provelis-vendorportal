"""Fail-soft resume storage for inbound submissions."""

from __future__ import annotations

import logging
from uuid import UUID

from app.core.config import Settings
from app.services.storage import AzureBlobStorageService, StoredFile, StorageServiceError

logger = logging.getLogger(__name__)


def store_resume_safely(
    settings: Settings,
    *,
    submission_id: UUID,
    file_name: str,
    content_type: str,
    data: bytes,
) -> StoredFile | None:
    """Upload a resume blob; return None (never raise) if unavailable."""
    if not data:
        return None
    service = AzureBlobStorageService(settings=settings)
    if not service.has_sourcing_resume_storage:
        logger.info("Resume storage skipped — Azure Blob not configured.")
        return None
    try:
        return service.upload_vendor_submission_resume(
            submission_id=submission_id,
            file_name=file_name,
            content_type=content_type,
            file_data=data,
        )
    except StorageServiceError as exc:
        logger.warning("Resume storage failed: %s", exc)
        return None

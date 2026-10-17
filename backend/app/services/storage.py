from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePosixPath
from uuid import UUID, uuid4

from azure.core.exceptions import AzureError, ResourceNotFoundError
from azure.storage.blob import BlobServiceClient, ContentSettings

from app.core.config import Settings


class StorageServiceError(Exception):
    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


@dataclass(slots=True)
class StoredFile:
    bucket_name: str
    storage_path: str
    content_type: str
    storage_url: str
    storage_provider: str


class AzureBlobStorageService:
    PROVIDER_NAME = "AZURE_BLOB"

    def __init__(self, *, settings: Settings) -> None:
        self._settings = settings
        self._blob_service_client: BlobServiceClient | None = None

    @property
    def is_configured(self) -> bool:
        return (
            self._settings.azure_storage_connection_string.strip() != ""
            and self._settings.azure_storage_container_attachments.strip() != ""
        )

    @property
    def has_vendor_invoice_storage(self) -> bool:
        return (
            self._settings.azure_storage_connection_string.strip() != ""
            and self._settings.azure_storage_container_invoices.strip() != ""
        )

    @property
    def has_vendor_compliance_storage(self) -> bool:
        return (
            self._settings.azure_storage_connection_string.strip() != ""
            and self._settings.azure_storage_container_compliance_documents.strip() != ""
        )

    @property
    def has_sourcing_resume_storage(self) -> bool:
        return (
            self._settings.azure_storage_connection_string.strip() != ""
            and self._settings.azure_storage_container_sourcing_resumes.strip() != ""
        )

    def upload_ticket_attachment(
        self,
        *,
        ticket_id: UUID,
        file_name: str,
        content_type: str,
        file_data: bytes,
        message_id: UUID | None = None,
    ) -> StoredFile:
        if not self.is_configured:
            raise StorageServiceError(
                "Ticket attachments require Azure Blob Storage configuration."
            )

        container_name = self._settings.azure_storage_container_attachments
        blob_path = self._build_ticket_attachment_path(
            ticket_id=ticket_id,
            file_name=file_name,
            message_id=message_id,
        )
        self._upload_blob(
            container_name=container_name,
            blob_path=blob_path,
            content_type=content_type,
            file_data=file_data,
        )
        return self._build_stored_file(
            bucket_name=container_name,
            storage_path=blob_path,
            content_type=content_type or "application/octet-stream",
        )

    def upload_vendor_invoice_file(
        self,
        *,
        invoice_id: UUID,
        file_name: str,
        content_type: str,
        file_data: bytes,
    ) -> StoredFile:
        if not self.has_vendor_invoice_storage:
            raise StorageServiceError(
                "Vendor invoice files require Azure Blob Storage configuration."
            )

        container_name = self._settings.azure_storage_container_invoices
        blob_path = self._build_vendor_invoice_path(
            invoice_id=invoice_id,
            file_name=file_name,
        )
        self._upload_blob(
            container_name=container_name,
            blob_path=blob_path,
            content_type=content_type,
            file_data=file_data,
        )
        return self._build_stored_file(
            bucket_name=container_name,
            storage_path=blob_path,
            content_type=content_type or "application/octet-stream",
        )

    def upload_vendor_compliance_document(
        self,
        *,
        vendor_id: UUID,
        document_id: UUID,
        version_id: UUID,
        document_type: str,
        file_name: str,
        content_type: str,
        file_data: bytes,
    ) -> StoredFile:
        if not self.has_vendor_compliance_storage:
            raise StorageServiceError(
                "Vendor compliance document storage is not configured."
            )

        container_name = self._settings.azure_storage_container_compliance_documents
        blob_path = self._build_vendor_compliance_document_path(
            vendor_id=vendor_id,
            document_id=document_id,
            version_id=version_id,
            document_type=document_type,
            file_name=file_name,
        )
        self._upload_blob(
            container_name=container_name,
            blob_path=blob_path,
            content_type=content_type,
            file_data=file_data,
        )
        return self._build_stored_file(
            bucket_name=container_name,
            storage_path=blob_path,
            content_type=content_type or "application/octet-stream",
        )

    def upload_vendor_submission_resume(
        self,
        *,
        submission_id: UUID,
        file_name: str,
        content_type: str,
        file_data: bytes,
    ) -> StoredFile:
        if not self.has_sourcing_resume_storage:
            raise StorageServiceError(
                "Vendor submission resumes require Azure Blob Storage configuration."
            )

        container_name = self._settings.azure_storage_container_sourcing_resumes
        self._ensure_container(container_name)
        safe_name = PurePosixPath(file_name).name.replace(" ", "_")
        blob_path = f"submissions/{submission_id}/{uuid4()}-{safe_name}"
        self._upload_blob(
            container_name=container_name,
            blob_path=blob_path,
            content_type=content_type,
            file_data=file_data,
        )
        return self._build_stored_file(
            bucket_name=container_name,
            storage_path=blob_path,
            content_type=content_type or "application/octet-stream",
        )

    def _ensure_container(self, container_name: str) -> None:
        """Create the container if it does not exist (idempotent, best-effort)."""
        try:
            self._get_blob_service_client().create_container(container_name)
        except AzureError:
            # Already exists (ResourceExistsError) or insufficient perms — the
            # subsequent upload will surface any real problem.
            pass

    def download_attachment(
        self,
        *,
        bucket_name: str,
        storage_path: str,
    ) -> bytes:
        if not self.is_configured:
            raise StorageServiceError(
                "Azure Blob Storage is not configured."
            )

        blob_client = self._get_blob_service_client().get_blob_client(
            container=bucket_name,
            blob=storage_path,
        )
        try:
            return blob_client.download_blob().readall()
        except ResourceNotFoundError as exc:
            raise StorageServiceError(
                f"Attachment not found in Azure Blob Storage: {bucket_name}/{storage_path}"
            ) from exc
        except AzureError as exc:
            raise StorageServiceError(
                f"Failed to download attachment from Azure Blob Storage: {exc}"
            ) from exc

    def delete_attachment(
        self,
        *,
        bucket_name: str,
        storage_path: str,
    ) -> None:
        if not self.is_configured:
            return

        blob_client = self._get_blob_service_client().get_blob_client(
            container=bucket_name,
            blob=storage_path,
        )
        try:
            blob_client.delete_blob(delete_snapshots="include")
        except ResourceNotFoundError:
            return
        except AzureError:
            return

    def _upload_blob(
        self,
        *,
        container_name: str,
        blob_path: str,
        content_type: str,
        file_data: bytes,
    ) -> None:
        blob_client = self._get_blob_service_client().get_blob_client(
            container=container_name,
            blob=blob_path,
        )
        try:
            blob_client.upload_blob(
                file_data,
                overwrite=False,
                content_settings=ContentSettings(
                    content_type=content_type or "application/octet-stream",
                ),
            )
        except AzureError as exc:
            raise StorageServiceError(
                f"Failed to upload file to Azure Blob Storage: {exc}"
            ) from exc

    def _build_stored_file(
        self,
        *,
        bucket_name: str,
        storage_path: str,
        content_type: str,
    ) -> StoredFile:
        return StoredFile(
            bucket_name=bucket_name,
            storage_path=storage_path,
            content_type=content_type,
            storage_url=self._build_blob_url(bucket_name=bucket_name, storage_path=storage_path),
            storage_provider=self.PROVIDER_NAME,
        )

    def _build_ticket_attachment_path(
        self,
        *,
        ticket_id: UUID,
        file_name: str,
        message_id: UUID | None = None,
    ) -> str:
        safe_name = PurePosixPath(file_name).name.replace(" ", "_")
        if message_id is None:
            return f"tickets/{ticket_id}/root/{uuid4()}-{safe_name}"
        return f"tickets/{ticket_id}/messages/{message_id}/{uuid4()}-{safe_name}"

    def _build_vendor_invoice_path(self, *, invoice_id: UUID, file_name: str) -> str:
        safe_name = PurePosixPath(file_name).name.replace(" ", "_")
        return f"vendor-invoices/{invoice_id}/{uuid4()}-{safe_name}"

    def _build_vendor_compliance_document_path(
        self,
        *,
        vendor_id: UUID,
        document_id: UUID,
        version_id: UUID,
        document_type: str,
        file_name: str,
    ) -> str:
        safe_document_type = PurePosixPath(document_type).name.replace(" ", "_").upper()
        safe_name = PurePosixPath(file_name).name.replace(" ", "_")
        return (
            f"vendor-compliance-documents/{vendor_id}/{safe_document_type}/"
            f"{document_id}/{version_id}-{safe_name}"
        )

    def _build_blob_url(self, *, bucket_name: str, storage_path: str) -> str:
        return (
            f"https://{self._settings.azure_storage_account}.blob.core.windows.net/"
            f"{bucket_name}/{storage_path}"
        )

    def _get_blob_service_client(self) -> BlobServiceClient:
        if self._blob_service_client is None:
            self._blob_service_client = BlobServiceClient.from_connection_string(
                self._settings.azure_storage_connection_string,
            )
        return self._blob_service_client


StorageService = AzureBlobStorageService

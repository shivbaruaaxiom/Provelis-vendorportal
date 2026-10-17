from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.enums import VendorInvoiceStatus
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_user import VendorUser
from app.models.worker import Worker
from app.schemas.vendor_onboarding import VendorOnboardingResponse, VendorOnboardingStep
from app.services.vendor_compliance_documents import VendorComplianceDocumentService


class VendorOnboardingService:
    """Builds the vendor "Getting started" checklist shown on the dashboard.

    Step completion is derived from live state so the checklist always reflects
    reality; the only stored flag is the per-user ``onboarding_dismissed_at``.
    """

    def __init__(self, *, db: Session) -> None:
        self._db = db

    def build_onboarding(self, *, current_vendor_user: VendorUser) -> VendorOnboardingResponse:
        vendor_id = current_vendor_user.vendor_id

        steps = self._build_steps(
            compliance_complete=self._compliance_complete(vendor_id=vendor_id),
            invoice_complete=self._has_submitted_invoice(vendor_id=vendor_id),
            has_workers=self._worker_count(vendor_id=vendor_id) > 0,
        )

        completed_count = sum(1 for step in steps if step.complete)
        return VendorOnboardingResponse(
            dismissed=current_vendor_user.onboarding_dismissed_at is not None,
            all_complete=completed_count == len(steps),
            completed_count=completed_count,
            total_count=len(steps),
            steps=steps,
        )

    @staticmethod
    def _build_steps(
        *,
        compliance_complete: bool,
        invoice_complete: bool,
        has_workers: bool,
    ) -> list[VendorOnboardingStep]:
        return [
            VendorOnboardingStep(
                key="compliance_documents",
                title="Upload your compliance documents",
                description=(
                    "Provide the required documents (W-9, insurance, bank details and more) "
                    "so your invoices can be processed without delay."
                ),
                complete=compliance_complete,
                action_label="Upload documents",
                action_href="/vendor/compliance-documents",
            ),
            VendorOnboardingStep(
                key="submit_invoice",
                title="Submit your first invoice",
                description=(
                    "Build an invoice from your open weeks and submit it for review. "
                    "You can track its progress at every stage."
                ),
                complete=invoice_complete,
                action_label="Create invoice",
                action_href="/vendor/create-invoice",
            ),
            VendorOnboardingStep(
                key="review_workers",
                title="Review your workers",
                description=(
                    "Your workers are synced from our records. Review the directory so you "
                    "know who is available to bill against."
                ),
                complete=has_workers,
                action_label="View workers",
                action_href="/vendor/workers",
            ),
        ]

    def dismiss(self, *, current_vendor_user: VendorUser) -> None:
        if current_vendor_user.onboarding_dismissed_at is None:
            current_vendor_user.onboarding_dismissed_at = datetime.now(UTC)
            self._db.add(current_vendor_user)
            self._db.commit()

    def _compliance_complete(self, *, vendor_id: UUID) -> bool:
        compliance_service = VendorComplianceDocumentService(db=self._db)
        eligibility = compliance_service.compute_invoice_eligibility(vendor_id=vendor_id)
        return eligibility.can_submit_invoice

    def _has_submitted_invoice(self, *, vendor_id: UUID) -> bool:
        return (
            self._db.query(VendorInvoice.invoice_id)
            .filter(
                VendorInvoice.vendor_id == vendor_id,
                VendorInvoice.status != VendorInvoiceStatus.DRAFT,
            )
            .first()
            is not None
        )

    def _worker_count(self, *, vendor_id: UUID) -> int:
        return (
            self._db.query(func.count(Worker.worker_id))
            .filter(Worker.vendor_id == vendor_id)
            .scalar()
            or 0
        )

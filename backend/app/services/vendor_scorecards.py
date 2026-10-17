from __future__ import annotations

from uuid import UUID

from sqlalchemy import distinct, func
from sqlalchemy.orm import Session

from app.models.enums import ComplianceDocumentStatus, VendorInvoiceStatus
from app.models.invoice_lifecycle_event import InvoiceLifecycleEvent
from app.models.vendor import Vendor
from app.models.vendor_compliance_document import VendorComplianceDocument
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_user import VendorUser
from app.models.worker import Worker
from app.schemas.vendor_scorecards import VendorScorecardItem, VendorScorecardUser

# Lifecycle events that mean an invoice did NOT pass cleanly on first review.
_INVOICE_PROBLEM_EVENTS = (
    "INVOICE_VALIDATION_ISSUES_FOUND",
    "INVOICE_CORRECTION_REQUESTED",
    "INVOICE_REJECTED",
)

# Required compliance documents the vendor still needs to act on.
_COMPLIANCE_ISSUE_STATUSES = (
    ComplianceDocumentStatus.MISSING,
    ComplianceDocumentStatus.REJECTED,
    ComplianceDocumentStatus.EXPIRED,
)
_COMPLIANCE_PENDING_STATUSES = (
    ComplianceDocumentStatus.PENDING_REVIEW,
    ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW,
)


class VendorScorecardService:
    """Builds Axiom-facing per-vendor scorecards from live operational data.

    Two measurable dimensions are scored: invoice accuracy (how often a vendor's
    invoices pass review without exceptions/corrections/rejections) and compliance
    health (how much of their required documentation is approved). Candidate
    *quality* is intentionally not scored — we only mirror workers from QuickBooks
    and hold no interview/placement/rating signal — so we expose a candidate count
    for context instead.
    """

    def __init__(self, *, db: Session) -> None:
        self._db = db

    def build_scorecards(self) -> list[VendorScorecardItem]:
        vendors = self._db.query(Vendor).order_by(Vendor.vendor_name).all()

        invoice_totals = self._invoice_totals_by_vendor()
        invoice_problems = self._invoice_problems_by_vendor()
        compliance = self._compliance_counts_by_vendor()
        worker_counts = self._worker_counts_by_vendor()
        users_by_vendor = self._users_by_vendor()

        scorecards: list[VendorScorecardItem] = []
        for vendor in vendors:
            vendor_id = vendor.vendor_id
            total_invoices = invoice_totals.get(vendor_id, 0)
            problem_invoices = min(invoice_problems.get(vendor_id, 0), total_invoices)
            accuracy_rate = self._rate(total_invoices - problem_invoices, total_invoices)

            comp = compliance.get(vendor_id, {})
            required = comp.get("required", 0)
            approved = comp.get("approved", 0)
            issues = comp.get("issues", 0)
            pending = comp.get("pending", 0)
            compliance_rate = self._rate(approved, required)

            users = users_by_vendor.get(vendor_id, [])

            scorecards.append(
                VendorScorecardItem(
                    vendor_id=vendor_id,
                    vendor_name=vendor.vendor_name,
                    status=self._enum_value(vendor.status),
                    users=users,
                    user_count=len(users),
                    total_invoices=total_invoices,
                    invoices_with_exceptions=problem_invoices,
                    invoice_accuracy_rate=accuracy_rate,
                    required_documents=required,
                    approved_documents=approved,
                    compliance_issues=issues,
                    pending_documents=pending,
                    compliance_health_rate=compliance_rate,
                    candidate_count=worker_counts.get(vendor_id, 0),
                    overall_score=self._overall_score(accuracy_rate, compliance_rate),
                )
            )
        return scorecards

    # ----- aggregate queries -----

    def _invoice_totals_by_vendor(self) -> dict[UUID, int]:
        rows = (
            self._db.query(VendorInvoice.vendor_id, func.count(VendorInvoice.invoice_id))
            .filter(VendorInvoice.status != VendorInvoiceStatus.DRAFT)
            .group_by(VendorInvoice.vendor_id)
            .all()
        )
        return {vendor_id: count for vendor_id, count in rows}

    def _invoice_problems_by_vendor(self) -> dict[UUID, int]:
        rows = (
            self._db.query(
                VendorInvoice.vendor_id,
                func.count(distinct(InvoiceLifecycleEvent.invoice_id)),
            )
            .join(
                InvoiceLifecycleEvent,
                InvoiceLifecycleEvent.invoice_id == VendorInvoice.invoice_id,
            )
            .filter(
                VendorInvoice.status != VendorInvoiceStatus.DRAFT,
                InvoiceLifecycleEvent.event_type.in_(_INVOICE_PROBLEM_EVENTS),
            )
            .group_by(VendorInvoice.vendor_id)
            .all()
        )
        return {vendor_id: count for vendor_id, count in rows}

    def _compliance_counts_by_vendor(self) -> dict[UUID, dict[str, int]]:
        rows = (
            self._db.query(
                VendorComplianceDocument.vendor_id,
                VendorComplianceDocument.status,
                func.count(VendorComplianceDocument.document_id),
            )
            .filter(VendorComplianceDocument.is_required.is_(True))
            .group_by(
                VendorComplianceDocument.vendor_id,
                VendorComplianceDocument.status,
            )
            .all()
        )
        result: dict[UUID, dict[str, int]] = {}
        for vendor_id, status, count in rows:
            bucket = result.setdefault(
                vendor_id, {"required": 0, "approved": 0, "issues": 0, "pending": 0}
            )
            bucket["required"] += count
            if status == ComplianceDocumentStatus.APPROVED:
                bucket["approved"] += count
            elif status in _COMPLIANCE_ISSUE_STATUSES:
                bucket["issues"] += count
            elif status in _COMPLIANCE_PENDING_STATUSES:
                bucket["pending"] += count
        return result

    def _users_by_vendor(self) -> dict[UUID, list[VendorScorecardUser]]:
        rows = (
            self._db.query(VendorUser)
            .order_by(VendorUser.full_name, VendorUser.email)
            .all()
        )
        result: dict[UUID, list[VendorScorecardUser]] = {}
        for user in rows:
            result.setdefault(user.vendor_id, []).append(
                VendorScorecardUser(
                    user_id=user.user_id,
                    full_name=user.full_name,
                    email=user.email,
                    role=self._enum_value(user.role),
                    is_active=bool(user.is_active),
                )
            )
        return result

    def _worker_counts_by_vendor(self) -> dict[UUID, int]:
        rows = (
            self._db.query(Worker.vendor_id, func.count(Worker.worker_id))
            .group_by(Worker.vendor_id)
            .all()
        )
        return {vendor_id: count for vendor_id, count in rows}

    # ----- pure scoring helpers -----

    @staticmethod
    def _rate(numerator: int, denominator: int) -> float | None:
        if denominator <= 0:
            return None
        return round(max(0, numerator) / denominator, 4)

    @staticmethod
    def _overall_score(
        accuracy_rate: float | None,
        compliance_rate: float | None,
    ) -> float | None:
        available = [rate for rate in (accuracy_rate, compliance_rate) if rate is not None]
        if not available:
            return None
        return round(sum(available) / len(available), 4)

    @staticmethod
    def _enum_value(value: object) -> str:
        return value.value if hasattr(value, "value") else str(value)

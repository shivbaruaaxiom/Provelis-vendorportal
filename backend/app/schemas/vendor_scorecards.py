from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel


class VendorScorecardUser(BaseModel):
    user_id: UUID
    full_name: str | None = None
    email: str
    role: str
    is_active: bool


class VendorScorecardItem(BaseModel):
    vendor_id: UUID
    vendor_name: str | None = None
    status: str

    users: list[VendorScorecardUser] = []
    user_count: int = 0

    # Invoice accuracy
    total_invoices: int = 0
    invoices_with_exceptions: int = 0
    invoice_accuracy_rate: float | None = None

    # Compliance health
    required_documents: int = 0
    approved_documents: int = 0
    compliance_issues: int = 0
    pending_documents: int = 0
    compliance_health_rate: float | None = None

    # Context (candidate quality is not measurable from QuickBooks-synced data,
    # so we expose the candidate count only, not a quality score).
    candidate_count: int = 0

    # Overall (mean of the available rates, 0..1)
    overall_score: float | None = None


class VendorScorecardListResponse(BaseModel):
    scorecards: list[VendorScorecardItem]

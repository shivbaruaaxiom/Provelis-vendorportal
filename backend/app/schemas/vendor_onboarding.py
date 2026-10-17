from __future__ import annotations

from pydantic import BaseModel


class VendorOnboardingStep(BaseModel):
    key: str
    title: str
    description: str
    complete: bool
    action_label: str
    action_href: str


class VendorOnboardingResponse(BaseModel):
    dismissed: bool
    all_complete: bool
    completed_count: int
    total_count: int
    steps: list[VendorOnboardingStep]

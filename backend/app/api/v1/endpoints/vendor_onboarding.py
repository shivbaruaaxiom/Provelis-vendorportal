from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_vendor_user
from app.db.session import get_db_session
from app.models.vendor_user import VendorUser
from app.schemas.vendor_onboarding import VendorOnboardingResponse
from app.services.vendor_onboarding import VendorOnboardingService

router = APIRouter()


@router.get("/vendor/onboarding", response_model=VendorOnboardingResponse)
def get_vendor_onboarding(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    db: Session = Depends(get_db_session),
) -> VendorOnboardingResponse:
    service = VendorOnboardingService(db=db)
    return service.build_onboarding(current_vendor_user=current_vendor_user)


@router.post("/vendor/onboarding/dismiss", status_code=status.HTTP_204_NO_CONTENT)
def dismiss_vendor_onboarding(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    db: Session = Depends(get_db_session),
) -> None:
    service = VendorOnboardingService(db=db)
    service.dismiss(current_vendor_user=current_vendor_user)

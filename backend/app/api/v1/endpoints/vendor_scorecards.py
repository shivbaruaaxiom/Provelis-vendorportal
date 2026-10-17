from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_internal_user
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.schemas.vendor_scorecards import VendorScorecardListResponse
from app.services.vendor_scorecards import VendorScorecardService

router = APIRouter()


@router.get("/axiom/vendor-scorecards", response_model=VendorScorecardListResponse)
def get_vendor_scorecards(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> VendorScorecardListResponse:
    service = VendorScorecardService(db=db)
    return VendorScorecardListResponse(scorecards=service.build_scorecards())

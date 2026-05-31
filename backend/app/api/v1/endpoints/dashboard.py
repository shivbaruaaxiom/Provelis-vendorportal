from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_internal_user
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.schemas.dashboard import DashboardResponse
from app.services.dashboard import DashboardService

router = APIRouter()


@router.get("/axiom/dashboard", response_model=DashboardResponse)
def get_axiom_dashboard(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    db: Session = Depends(get_db_session),
) -> DashboardResponse:
    service = DashboardService(db=db)
    payload = service.build_dashboard()
    return DashboardResponse.model_validate(payload)

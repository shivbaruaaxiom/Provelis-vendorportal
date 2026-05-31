from fastapi import APIRouter, Depends

from app.api.dependencies import get_health_service
from app.schemas.health import DatabaseHealthCheck, HealthCheck
from app.services.health import HealthService

router = APIRouter()


@router.get("", response_model=HealthCheck, summary="Health check")
async def health_check(
    health_service: HealthService = Depends(get_health_service),
) -> HealthCheck:
    return health_service.get_status()


@router.get("/db", response_model=DatabaseHealthCheck, summary="Database health check")
async def database_health_check(
    health_service: HealthService = Depends(get_health_service),
) -> DatabaseHealthCheck:
    return health_service.get_database_status()

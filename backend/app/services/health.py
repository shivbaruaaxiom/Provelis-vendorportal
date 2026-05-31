from app.core.config import Settings
from app.db.session import check_database_connection
from app.schemas.health import DatabaseHealthCheck, HealthCheck


class HealthService:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def get_status(self) -> HealthCheck:
        return HealthCheck(
            status="ok",
            environment=self._settings.environment,
            version=self._settings.version,
        )

    def get_database_status(self) -> DatabaseHealthCheck:
        is_connected, detail = check_database_connection()
        return DatabaseHealthCheck(
            status="ok" if is_connected else "error",
            database_connected=is_connected,
            detail=detail,
        )

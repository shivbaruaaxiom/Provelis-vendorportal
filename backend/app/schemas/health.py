from pydantic import BaseModel


class HealthCheck(BaseModel):
    status: str
    environment: str
    version: str


class DatabaseHealthCheck(BaseModel):
    status: str
    database_connected: bool
    detail: str

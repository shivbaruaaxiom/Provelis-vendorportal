import json
from functools import lru_cache
from typing import Literal
from urllib.parse import quote_plus

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    project_name: str = Field(default="Vendor Portal API", alias="PROJECT_NAME")
    version: str = Field(default="0.1.0", alias="VERSION")
    environment: Literal["local", "development", "staging", "production"] = Field(
        default="local",
        alias="ENVIRONMENT",
    )
    debug: bool = Field(default=True, alias="DEBUG")
    api_v1_str: str = Field(default="/api/v1", alias="API_V1_STR")
    database_url: str = Field(
        default="",
        validation_alias=AliasChoices("POSTGRES_URI", "DATABASE_URL"),
    )
    azure_db_host: str = Field(default="", alias="AZURE_DB_HOST")
    azure_db_port: int = Field(default=5432, alias="AZURE_DB_PORT")
    azure_db_name: str = Field(default="", alias="AZURE_DB_NAME")
    azure_db_user: str = Field(default="", alias="AZURE_DB_USER")
    azure_db_password: str = Field(default="", alias="AZURE_DB_PASSWORD")
    azure_db_sslmode: str = Field(default="require", alias="AZURE_DB_SSLMODE")
    backend_cors_origins: list[str] = Field(
        default=["http://localhost:3000", "http://127.0.0.1:3000"],
        alias="BACKEND_CORS_ORIGINS",
    )
    jwt_secret_key: str = Field(
        default="change-me-in-production",
        alias="JWT_SECRET_KEY",
    )
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    jwt_access_token_expire_minutes: int = Field(
        default=60,
        alias="JWT_ACCESS_TOKEN_EXPIRE_MINUTES",
    )
    auth_rate_limit_window_minutes: int = Field(
        default=15,
        alias="AUTH_RATE_LIMIT_WINDOW_MINUTES",
    )
    auth_rate_limit_block_minutes: int = Field(
        default=15,
        alias="AUTH_RATE_LIMIT_BLOCK_MINUTES",
    )
    auth_login_max_attempts_per_email: int = Field(
        default=5,
        alias="AUTH_LOGIN_MAX_ATTEMPTS_PER_EMAIL",
    )
    auth_login_max_attempts_per_ip: int = Field(
        default=20,
        alias="AUTH_LOGIN_MAX_ATTEMPTS_PER_IP",
    )
    auth_password_reset_request_max_attempts_per_email: int = Field(
        default=3,
        alias="AUTH_PASSWORD_RESET_REQUEST_MAX_ATTEMPTS_PER_EMAIL",
    )
    auth_password_reset_request_max_attempts_per_ip: int = Field(
        default=10,
        alias="AUTH_PASSWORD_RESET_REQUEST_MAX_ATTEMPTS_PER_IP",
    )
    auth_password_reset_verify_max_attempts_per_email: int = Field(
        default=5,
        alias="AUTH_PASSWORD_RESET_VERIFY_MAX_ATTEMPTS_PER_EMAIL",
    )
    auth_password_reset_verify_max_attempts_per_ip: int = Field(
        default=20,
        alias="AUTH_PASSWORD_RESET_VERIFY_MAX_ATTEMPTS_PER_IP",
    )
    auth_session_cleanup_enabled: bool = Field(
        default=True,
        alias="AUTH_SESSION_CLEANUP_ENABLED",
    )
    auth_session_retention_days: int = Field(
        default=7,
        alias="AUTH_SESSION_RETENTION_DAYS",
    )
    auth_session_cleanup_hour: int = Field(
        default=0,
        alias="AUTH_SESSION_CLEANUP_HOUR",
    )
    auth_session_cleanup_minute: int = Field(
        default=30,
        alias="AUTH_SESSION_CLEANUP_MINUTE",
    )
    password_reset_otp_length: int = Field(
        default=6,
        alias="PASSWORD_RESET_OTP_LENGTH",
    )
    password_reset_otp_expire_minutes: int = Field(
        default=10,
        alias="PASSWORD_RESET_OTP_EXPIRE_MINUTES",
    )
    password_reset_token_expire_minutes: int = Field(
        default=15,
        alias="PASSWORD_RESET_TOKEN_EXPIRE_MINUTES",
    )
    password_reset_max_attempts: int = Field(
        default=5,
        alias="PASSWORD_RESET_MAX_ATTEMPTS",
    )
    password_reset_email_from_address: str = Field(
        default="no-reply@axiomglobal.com",
        validation_alias=AliasChoices(
            "EMAIL_SENDER_ADDRESS",
            "PASSWORD_RESET_EMAIL_FROM_ADDRESS",
        ),
    )
    password_reset_email_from_name: str = Field(
        default="Axiom Vendor Portal",
        validation_alias=AliasChoices(
            "EMAIL_SENDER_NAME",
            "PASSWORD_RESET_EMAIL_FROM_NAME",
        ),
    )
    vendor_portal_support_email: str = Field(
        default="support@axiomglobal.com",
        validation_alias=AliasChoices(
            "VENDOR_PORTAL_SUPPORT_EMAIL",
            "EMAIL_SENDER_ADDRESS",
        ),
    )
    vendor_portal_invite_signature_name: str = Field(
        default="Axiom Vendor Portal Team",
        validation_alias=AliasChoices(
            "VENDOR_PORTAL_INVITE_SIGNATURE_NAME",
            "EMAIL_SENDER_NAME",
        ),
    )
    vendor_portal_invite_signature_title: str = Field(
        default="Vendor Enablement",
        alias="VENDOR_PORTAL_INVITE_SIGNATURE_TITLE",
    )
    vendor_portal_invoice_cutover_date: str = Field(
        default="the communicated go-live date",
        alias="VENDOR_PORTAL_INVOICE_CUTOVER_DATE",
    )
    email_delivery_provider: Literal["logging", "graph"] = Field(
        default="logging",
        alias="EMAIL_DELIVERY_PROVIDER",
    )
    azure_tenant_id: str = Field(default="", alias="AZURE_TENANT_ID")
    azure_client_id: str = Field(default="", alias="AZURE_CLIENT_ID")
    azure_client_secret: str = Field(default="", alias="AZURE_CLIENT_SECRET")
    graph_api_base_url: str = Field(
        default="https://graph.microsoft.com/v1.0",
        alias="GRAPH_API_BASE_URL",
    )
    graph_scope: str = Field(
        default="https://graph.microsoft.com/.default",
        alias="GRAPH_SCOPE",
    )
    qb_client_id: str = Field(default="", alias="QB_CLIENT_ID")
    qb_client_secret: str = Field(default="", alias="QB_CLIENT_SECRET")
    qb_redirect_uri: str = Field(default="", alias="QB_REDIRECT_URI")
    qb_sandbox_client_id: str = Field(default="", alias="QB_SANDBOX_CLIENT_ID")
    qb_sandbox_client_secret: str = Field(default="", alias="QB_SANDBOX_CLIENT_SECRET")
    qb_sandbox_redirect_uri: str = Field(default="", alias="QB_SANDBOX_REDIRECT_URI")
    qb_production_client_id: str = Field(default="", alias="QB_PRODUCTION_CLIENT_ID")
    qb_production_client_secret: str = Field(
        default="",
        alias="QB_PRODUCTION_CLIENT_SECRET",
    )
    qb_production_redirect_uri: str = Field(
        default="",
        alias="QB_PRODUCTION_REDIRECT_URI",
    )
    qb_environment: Literal["sandbox", "production"] = Field(
        default="sandbox",
        alias="QB_ENVIRONMENT",
    )
    qb_token_encryption_keys: str = Field(
        default="",
        alias="QB_TOKEN_ENCRYPTION_KEYS",
    )
    qb_oauth_state_ttl_seconds: int = Field(
        default=600,
        alias="QB_OAUTH_STATE_TTL_SECONDS",
    )
    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_service_role_key: str = Field(
        default="",
        alias="SUPABASE_SERVICE_ROLE_KEY",
    )
    supabase_ticket_attachments_bucket: str = Field(
        default="ticket-attachments",
        alias="SUPABASE_TICKET_ATTACHMENTS_BUCKET",
    )
    supabase_vendor_invoice_bucket: str = Field(
        default="vendor-invoice",
        alias="SUPABASE_VENDOR_INVOICE_BUCKET",
    )
    azure_storage_account: str = Field(default="", alias="AZURE_STORAGE_ACCOUNT")
    azure_storage_connection_string: str = Field(
        default="",
        alias="AZURE_STORAGE_CONNECTION_STRING",
    )
    azure_storage_container_invoices: str = Field(
        default="vendor-invoice",
        alias="AZURE_STORAGE_CONTAINER_INVOICES",
    )
    azure_storage_container_attachments: str = Field(
        default="ticket-attachments",
        alias="AZURE_STORAGE_CONTAINER_ATTACHMENTS",
    )
    azure_storage_container_compliance_documents: str = Field(
        default="vendor-compliance-documents",
        alias="AZURE_STORAGE_CONTAINER_COMPLIANCE_DOCUMENTS",
    )
    qb_hourly_sync_enabled: bool = Field(
        default=True,
        alias="QB_HOURLY_SYNC_ENABLED",
    )
    qb_hourly_sync_minute: int = Field(
        default=0,
        alias="QB_HOURLY_SYNC_MINUTE",
    )
    qb_hourly_sync_entities: list[str] = Field(
        default=["purchase_orders", "vendors", "workers", "bills"],
        alias="QB_HOURLY_SYNC_ENTITIES",
    )
    ticket_auto_close_enabled: bool = Field(
        default=True,
        alias="TICKET_AUTO_CLOSE_ENABLED",
    )
    ticket_auto_close_hour: int = Field(
        default=0,
        alias="TICKET_AUTO_CLOSE_HOUR",
    )
    ticket_auto_close_minute: int = Field(
        default=5,
        alias="TICKET_AUTO_CLOSE_MINUTE",
    )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @field_validator("qb_hourly_sync_entities", mode="before")
    @classmethod
    def parse_qb_hourly_sync_entities(cls, value: object) -> object:
        if value is None or isinstance(value, list):
            return value
        if not isinstance(value, str):
            return value

        text_value = value.strip()
        if not text_value:
            return []

        if text_value.startswith("["):
            try:
                parsed = json.loads(text_value)
            except json.JSONDecodeError:
                parsed = None
            if isinstance(parsed, list):
                return parsed

        return [item.strip() for item in text_value.split(",") if item.strip()]

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        if self.environment != "production":
            return self

        if self.debug:
            raise ValueError("DEBUG must be false in production.")

        if self.jwt_secret_key == "change-me-in-production":
            raise ValueError("JWT_SECRET_KEY must be set in production.")

        if not self.parsed_qb_token_encryption_keys:
            raise ValueError("QB_TOKEN_ENCRYPTION_KEYS must be set in production.")

        direct_url = self.database_url.strip()
        has_azure_db_config = all(
            (
                self.azure_db_host.strip(),
                self.azure_db_name.strip(),
                self.azure_db_user.strip(),
                self.azure_db_password.strip(),
            )
        )
        if not direct_url and not has_azure_db_config:
            raise ValueError(
                "Production requires DATABASE_URL/POSTGRES_URI or complete AZURE_DB_* settings."
            )

        if self.email_delivery_provider == "graph":
            required_graph_values = (
                self.azure_tenant_id.strip(),
                self.azure_client_id.strip(),
                self.azure_client_secret.strip(),
                self.password_reset_email_from_address.strip(),
            )
            if not all(required_graph_values):
                raise ValueError(
                    "EMAIL_DELIVERY_PROVIDER=graph requires AZURE_TENANT_ID, "
                    "AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, and EMAIL_SENDER_ADDRESS."
                )

        return self

    @model_validator(mode="after")
    def validate_hourly_sync_settings(self) -> "Settings":
        if not 0 <= self.qb_hourly_sync_minute <= 59:
            raise ValueError("QB_HOURLY_SYNC_MINUTE must be between 0 and 59.")

        allowed_entities = {"purchase_orders", "vendors", "workers", "bills"}
        normalized_entities = [entity.strip().lower() for entity in self.qb_hourly_sync_entities]
        invalid_entities = sorted(set(normalized_entities) - allowed_entities)
        if invalid_entities:
            raise ValueError(
                "QB_HOURLY_SYNC_ENTITIES contains unsupported values: "
                + ", ".join(invalid_entities)
            )

        self.qb_hourly_sync_entities = normalized_entities
        return self

    @model_validator(mode="after")
    def validate_ticket_auto_close_settings(self) -> "Settings":
        if not 0 <= self.ticket_auto_close_hour <= 23:
            raise ValueError("TICKET_AUTO_CLOSE_HOUR must be between 0 and 23.")
        if not 0 <= self.ticket_auto_close_minute <= 59:
            raise ValueError("TICKET_AUTO_CLOSE_MINUTE must be between 0 and 59.")
        return self

    @model_validator(mode="after")
    def validate_auth_rate_limit_settings(self) -> "Settings":
        numeric_values = {
            "AUTH_RATE_LIMIT_WINDOW_MINUTES": self.auth_rate_limit_window_minutes,
            "AUTH_RATE_LIMIT_BLOCK_MINUTES": self.auth_rate_limit_block_minutes,
            "AUTH_LOGIN_MAX_ATTEMPTS_PER_EMAIL": self.auth_login_max_attempts_per_email,
            "AUTH_LOGIN_MAX_ATTEMPTS_PER_IP": self.auth_login_max_attempts_per_ip,
            "AUTH_PASSWORD_RESET_REQUEST_MAX_ATTEMPTS_PER_EMAIL": self.auth_password_reset_request_max_attempts_per_email,
            "AUTH_PASSWORD_RESET_REQUEST_MAX_ATTEMPTS_PER_IP": self.auth_password_reset_request_max_attempts_per_ip,
            "AUTH_PASSWORD_RESET_VERIFY_MAX_ATTEMPTS_PER_EMAIL": self.auth_password_reset_verify_max_attempts_per_email,
            "AUTH_PASSWORD_RESET_VERIFY_MAX_ATTEMPTS_PER_IP": self.auth_password_reset_verify_max_attempts_per_ip,
        }
        for setting_name, setting_value in numeric_values.items():
            if setting_value <= 0:
                raise ValueError(f"{setting_name} must be greater than 0.")
        return self

    @model_validator(mode="after")
    def validate_auth_session_cleanup_settings(self) -> "Settings":
        if self.auth_session_retention_days <= 0:
            raise ValueError("AUTH_SESSION_RETENTION_DAYS must be greater than 0.")
        if not 0 <= self.auth_session_cleanup_hour <= 23:
            raise ValueError("AUTH_SESSION_CLEANUP_HOUR must be between 0 and 23.")
        if not 0 <= self.auth_session_cleanup_minute <= 59:
            raise ValueError("AUTH_SESSION_CLEANUP_MINUTE must be between 0 and 59.")
        return self

    @property
    def resolved_database_url(self) -> str:
        direct_url = self.database_url.strip()
        if direct_url:
            return direct_url

        azure_fields = (
            self.azure_db_host.strip(),
            self.azure_db_name.strip(),
            self.azure_db_user.strip(),
            self.azure_db_password.strip(),
        )
        if all(azure_fields):
            user = quote_plus(self.azure_db_user)
            password = quote_plus(self.azure_db_password)
            host = self.azure_db_host.strip()
            database = quote_plus(self.azure_db_name)
            sslmode = quote_plus(self.azure_db_sslmode.strip() or "require")
            return (
                f"postgresql+psycopg://{user}:{password}@{host}:{self.azure_db_port}/"
                f"{database}?sslmode={sslmode}"
            )

        return "sqlite:///./vendor_portal.db"

    @property
    def parsed_qb_token_encryption_keys(self) -> list[str]:
        text_value = self.qb_token_encryption_keys.strip()
        if not text_value:
            return []

        if text_value.startswith("["):
            try:
                parsed = json.loads(text_value)
            except json.JSONDecodeError:
                parsed = None
            if isinstance(parsed, list):
                return [str(item).strip() for item in parsed if str(item).strip()]

        return [item.strip() for item in text_value.split(",") if item.strip()]

    @property
    def active_qb_client_id(self) -> str:
        if self.qb_environment == "production":
            return self.qb_production_client_id.strip() or self.qb_client_id.strip()
        return self.qb_sandbox_client_id.strip() or self.qb_client_id.strip()

    @property
    def active_qb_client_secret(self) -> str:
        if self.qb_environment == "production":
            return (
                self.qb_production_client_secret.strip()
                or self.qb_client_secret.strip()
            )
        return self.qb_sandbox_client_secret.strip() or self.qb_client_secret.strip()

    @property
    def active_qb_redirect_uri(self) -> str:
        if self.qb_environment == "production":
            return (
                self.qb_production_redirect_uri.strip()
                or self.qb_redirect_uri.strip()
            )
        return self.qb_sandbox_redirect_uri.strip() or self.qb_redirect_uri.strip()

    @property
    def active_qb_config_env_names(self) -> tuple[tuple[str, str], ...]:
        if self.qb_environment == "production":
            fallback_names = (
                ("QB_PRODUCTION_CLIENT_ID", "QB_CLIENT_ID"),
                ("QB_PRODUCTION_CLIENT_SECRET", "QB_CLIENT_SECRET"),
                ("QB_PRODUCTION_REDIRECT_URI", "QB_REDIRECT_URI"),
            )
        else:
            fallback_names = (
                ("QB_SANDBOX_CLIENT_ID", "QB_CLIENT_ID"),
                ("QB_SANDBOX_CLIENT_SECRET", "QB_CLIENT_SECRET"),
                ("QB_SANDBOX_REDIRECT_URI", "QB_REDIRECT_URI"),
            )
        return fallback_names


@lru_cache
def get_settings() -> Settings:
    return Settings()

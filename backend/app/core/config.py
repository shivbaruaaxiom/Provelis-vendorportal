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
    # Postgres schema the app's tables live in. Default "public" = unchanged
    # behavior on the current DB. For the nexus-core migration set DB_SCHEMA=vendor_portal,
    # which makes the engine connect with search_path=vendor_portal,public.
    db_schema: str = Field(default="public", alias="DB_SCHEMA")
    # Shared secret for ACA → FastAPI internal/system calls (the signed-agreement
    # compliance handoff). Must match ACA_SYSTEM_KEY in the frontend env. Empty
    # disables the internal endpoint (all calls 401), so it is fail-closed.
    aca_system_key: str = Field(default="", alias="ACA_SYSTEM_KEY")
    backend_cors_origins: list[str] = Field(
        default=["http://localhost:3000", "http://127.0.0.1:3000"],
        alias="BACKEND_CORS_ORIGINS",
    )
    # --- HTTP hardening / DoS controls -----------------------------------
    # Global per-client rate limit applied to every HTTP route (on top of the
    # stricter DB-backed auth throttles). Fixed-window "<count>/<seconds>".
    rate_limit_enabled: bool = Field(default=True, alias="RATE_LIMIT_ENABLED")
    rate_limit_max_requests: int = Field(default=300, alias="RATE_LIMIT_MAX_REQUESTS")
    rate_limit_window_seconds: int = Field(default=60, alias="RATE_LIMIT_WINDOW_SECONDS")
    # Max accepted request body size (bytes). Requests advertising a larger
    # Content-Length are rejected with 413 before the body is read, bounding
    # memory-exhaustion DoS from large/multipart uploads. Default 25 MiB.
    max_request_body_bytes: int = Field(
        default=26_214_400,
        alias="MAX_REQUEST_BODY_BYTES",
    )
    # Number of trusted reverse-proxy hops in front of the app. When > 0 the
    # real client IP is read from X-Forwarded-For (right-to-left, skipping this
    # many trusted hops); when 0, XFF is ignored and request.client.host is used
    # so a client cannot spoof its IP to evade per-IP throttling.
    trusted_proxy_count: int = Field(default=0, alias="TRUSTED_PROXY_COUNT")
    security_headers_enabled: bool = Field(
        default=True,
        alias="SECURITY_HEADERS_ENABLED",
    )
    # --- WebSocket limits ------------------------------------------------
    ws_max_connections_per_user: int = Field(
        default=5,
        alias="WS_MAX_CONNECTIONS_PER_USER",
    )
    ws_receive_timeout_seconds: int = Field(
        default=300,
        alias="WS_RECEIVE_TIMEOUT_SECONDS",
    )
    ws_max_message_bytes: int = Field(default=4096, alias="WS_MAX_MESSAGE_BYTES")
    jwt_secret_key: str = Field(
        default="change-me-in-production",
        alias="JWT_SECRET_KEY",
    )
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    jwt_access_token_expire_minutes: int = Field(
        default=60,
        alias="JWT_ACCESS_TOKEN_EXPIRE_MINUTES",
    )
    # --- Clerk (shared SSO instance) -------------------------------------
    # Master switch for the Clerk auth path. While false the backend behaves
    # exactly as before (legacy HS256 only). Nothing below is consumed until
    # the dual-verify seam is wired in a later step.
    clerk_enabled: bool = Field(default=False, alias="CLERK_ENABLED")
    clerk_secret_key: str = Field(default="", alias="CLERK_SECRET_KEY")
    clerk_publishable_key: str = Field(
        default="",
        alias="NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    )
    # Issuer of Clerk session JWTs (e.g. https://clerk.<domain>). JWKS is read
    # from "{issuer}/.well-known/jwks.json" unless an explicit URL is given.
    clerk_issuer: str = Field(default="", alias="CLERK_ISSUER")
    clerk_jwks_url: str = Field(default="", alias="CLERK_JWKS_URL")
    # Allowed "azp" (authorized party) values on Clerk tokens — the frontend
    # origins permitted to use this instance.
    clerk_authorized_parties: list[str] = Field(
        default=[],
        alias="CLERK_AUTHORIZED_PARTIES",
    )
    # Pilot allowlist: only these emails route through Clerk during rollout.
    # Empty => no one is forced onto Clerk yet (legacy auth for everybody).
    clerk_pilot_emails: list[str] = Field(default=[], alias="CLERK_PILOT_EMAILS")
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
    email_delivery_provider: Literal["logging", "graph", "resend"] = Field(
        default="logging",
        alias="EMAIL_DELIVERY_PROVIDER",
    )
    # Resend API key — required when EMAIL_DELIVERY_PROVIDER=resend. The frontend
    # (ACA e-signature emails) already uses Resend; this lets the backend's
    # onboarding-invite and password-reset OTP emails send through it too.
    resend_api_key: str = Field(default="", alias="RESEND_API_KEY")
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
    azure_storage_container_sourcing_resumes: str = Field(
        default="sourcing-resumes",
        alias="AZURE_STORAGE_CONTAINER_SOURCING_RESUMES",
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
    compliance_expiry_alert_enabled: bool = Field(
        default=True,
        alias="COMPLIANCE_EXPIRY_ALERT_ENABLED",
    )
    compliance_expiry_alert_hour: int = Field(
        default=7,
        alias="COMPLIANCE_EXPIRY_ALERT_HOUR",
    )
    compliance_expiry_alert_minute: int = Field(
        default=0,
        alias="COMPLIANCE_EXPIRY_ALERT_MINUTE",
    )
    compliance_expiry_alert_thresholds_days: list[int] = Field(
        default=[30, 14, 7, 1],
        alias="COMPLIANCE_EXPIRY_ALERT_THRESHOLDS_DAYS",
    )

    # --- JobDiva (candidate sourcing) ------------------------------------
    # Shared base URL plus per-region credentials. Each region (USA / INDIA)
    # authenticates independently; the region is captured on every synced row
    # so jobs are clearly attributable to their source environment. Credential
    # resolution lives in app/services/jobdiva/regions.py.
    job_diva_base: str = Field(default="", alias="JOB_DIVA_BASE")
    job_diva_client_id_usa: str = Field(default="", alias="JOB_DIVA_CLIENT_ID_USA")
    job_diva_username_usa: str = Field(default="", alias="JOB_DIVA_USERNAME_USA")
    job_diva_password_usa: str = Field(default="", alias="JOB_DIVA_PASSWORD_USA")
    job_diva_client_id_india: str = Field(default="", alias="JOB_DIVA_CLIENT_ID_INDIA")
    job_diva_username_india: str = Field(default="", alias="JOB_DIVA_USERNAME_INDIA")
    job_diva_password_india: str = Field(default="", alias="JOB_DIVA_PASSWORD_INDIA")

    # --- Sourcing inbound (vendor reply ingestion via MS Graph) ----------
    # Reuses the AZURE_* Graph app credentials (needs Mail.Read on the app).
    # The mailbox we read replies from — defaults to the outreach from-address.
    sourcing_inbound_enabled: bool = Field(
        default=False, alias="SOURCING_INBOUND_ENABLED"
    )
    sourcing_reply_inbox_upn: str = Field(default="", alias="SOURCING_REPLY_INBOX_UPN")
    sourcing_inbound_lookback_hours: int = Field(
        default=72, alias="SOURCING_INBOUND_LOOKBACK_HOURS"
    )
    sourcing_inbound_poll_interval_seconds: int = Field(
        default=180, alias="SOURCING_INBOUND_POLL_INTERVAL_SECONDS"
    )
    # Default look-back (days) for the on-demand activities sync button. Kept
    # small so the button does an incremental refresh, not a full backfill.
    sourcing_activities_sync_lookback_days: int = Field(
        default=14, alias="SOURCING_ACTIVITIES_SYNC_LOOKBACK_DAYS"
    )

    @property
    def resolved_sourcing_reply_inbox_upn(self) -> str:
        """Mailbox to read vendor replies from; falls back to the send address."""
        return (
            self.sourcing_reply_inbox_upn.strip()
            or self.password_reset_email_from_address.strip()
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

    @field_validator(
        "clerk_authorized_parties",
        "clerk_pilot_emails",
        mode="before",
    )
    @classmethod
    def parse_clerk_string_lists(cls, value: object) -> object:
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
                return [str(item).strip() for item in parsed if str(item).strip()]

        return [item.strip() for item in text_value.split(",") if item.strip()]

    @field_validator("compliance_expiry_alert_thresholds_days", mode="before")
    @classmethod
    def parse_compliance_expiry_alert_thresholds(cls, value: object) -> object:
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

        return [int(item.strip()) for item in text_value.split(",") if item.strip()]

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

        if self.email_delivery_provider == "resend":
            if not self.resend_api_key.strip():
                raise ValueError(
                    "EMAIL_DELIVERY_PROVIDER=resend requires RESEND_API_KEY."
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
    def validate_compliance_expiry_alert_settings(self) -> "Settings":
        if not 0 <= self.compliance_expiry_alert_hour <= 23:
            raise ValueError("COMPLIANCE_EXPIRY_ALERT_HOUR must be between 0 and 23.")
        if not 0 <= self.compliance_expiry_alert_minute <= 59:
            raise ValueError("COMPLIANCE_EXPIRY_ALERT_MINUTE must be between 0 and 59.")
        thresholds = [int(value) for value in self.compliance_expiry_alert_thresholds_days]
        if any(value < 0 for value in thresholds):
            raise ValueError("COMPLIANCE_EXPIRY_ALERT_THRESHOLDS_DAYS must not be negative.")
        # Keep unique thresholds sorted descending so the alert job evaluates the
        # widest window first and narrows toward the expiry date.
        self.compliance_expiry_alert_thresholds_days = sorted(set(thresholds), reverse=True)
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

    @model_validator(mode="after")
    def validate_http_hardening_settings(self) -> "Settings":
        if self.rate_limit_max_requests <= 0:
            raise ValueError("RATE_LIMIT_MAX_REQUESTS must be greater than 0.")
        if self.rate_limit_window_seconds <= 0:
            raise ValueError("RATE_LIMIT_WINDOW_SECONDS must be greater than 0.")
        if self.max_request_body_bytes <= 0:
            raise ValueError("MAX_REQUEST_BODY_BYTES must be greater than 0.")
        if self.trusted_proxy_count < 0:
            raise ValueError("TRUSTED_PROXY_COUNT must not be negative.")
        if self.ws_max_connections_per_user <= 0:
            raise ValueError("WS_MAX_CONNECTIONS_PER_USER must be greater than 0.")
        if self.ws_receive_timeout_seconds <= 0:
            raise ValueError("WS_RECEIVE_TIMEOUT_SECONDS must be greater than 0.")
        if self.ws_max_message_bytes <= 0:
            raise ValueError("WS_MAX_MESSAGE_BYTES must be greater than 0.")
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
    def resolved_clerk_jwks_url(self) -> str:
        explicit = self.clerk_jwks_url.strip()
        if explicit:
            return explicit
        issuer = self.clerk_issuer.strip().rstrip("/")
        if issuer:
            return f"{issuer}/.well-known/jwks.json"
        return ""

    @property
    def clerk_pilot_email_set(self) -> set[str]:
        return {email.strip().lower() for email in self.clerk_pilot_emails if email.strip()}

    def is_clerk_pilot_email(self, email: str | None) -> bool:
        if not email:
            return False
        return email.strip().lower() in self.clerk_pilot_email_set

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

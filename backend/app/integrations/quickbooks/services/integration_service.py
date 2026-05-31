from __future__ import annotations
 
from datetime import UTC, datetime 
from typing import Any, Optional 
 
from sqlalchemy.orm import Session 
 
from app.models.internal_user import InternalUser 
from app.models.quickbooks_connection import QuickbooksConnection 
from app.services.quickbooks_client import QuickbooksClient, QuickbooksClientError 
from app.services.quickbooks_oauth import (
    QuickbooksEnvironment,
    QuickbooksOAuthError,
    QuickbooksOAuthService,
)
 
 
class QuickbooksIntegrationError(Exception): 
    def __init__(self, message: str, status_code: int) -> None: 
        super().__init__(message) 
        self.message = message 
        self.status_code = status_code 
 
 
class QuickbooksHealthCheckResult: 
    def __init__( 
        self, 
        healthy: bool, 
        checked_at: datetime, 
        detail: str, 
        error_detail: Optional[str] = None, 
        company_info: Optional[dict[str, Any]] = None, 
        connection: Optional[QuickbooksConnection] = None, 
    ) -> None: 
        self.healthy = healthy 
        self.checked_at = checked_at 
        self.detail = detail 
        self.error_detail = error_detail 
        self.company_info = company_info 
        self.connection = connection 
 
 
class QuickbooksIntegrationService: 
    def __init__(self, oauth_service: QuickbooksOAuthService) -> None: 
        self._oauth_service = oauth_service 
 
    def build_authorization_url(
        self,
        current_user: InternalUser,
        environment: QuickbooksEnvironment | None = None,
    ) -> str:
        '''Create OAuth state and return Intuit authorization URL.''' 
        try: 
            state = self._oauth_service.create_state(current_user, environment)
        except QuickbooksOAuthError as exc: 
            raise QuickbooksIntegrationError(str(exc), 500) from exc 
        return self._oauth_service.build_authorization_url(state, environment)
 
    def get_connection_status(
        self,
        db: Session,
        environment: QuickbooksEnvironment | None = None,
    ) -> Optional[QuickbooksConnection]:
        '''Return active QuickBooks connection, if any.''' 
        return self._oauth_service.get_active_connection(db, environment)
 
    def complete_oauth_callback( 
        self, 
        db: Session, 
        code: str, 
        realm_id: str, 
        state: str, 
    ) -> QuickbooksConnection: 
        '''Validate OAuth callback and persist refreshed tokens.''' 
        state_record = self._oauth_service.consume_state(state) 
        if state_record is None: 
            raise QuickbooksIntegrationError('Invalid or expired QuickBooks OAuth state.', 400) 
 
        try: 
            token_payload = self._oauth_service.exchange_code_for_tokens( 
                code=code, 
                realm_id=realm_id, 
                environment=state_record.environment,
            ) 
            return self._oauth_service.upsert_connection( 
                db=db, 
                token_payload=token_payload, 
                connected_by_user_id=state_record.user_id, 
                environment=state_record.environment,
            ) 
        except QuickbooksOAuthError as exc: 
            raise QuickbooksIntegrationError(str(exc), 502) from exc
 
    def refresh_connection( 
        self, 
        db: Session, 
        current_user: InternalUser, 
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksConnection: 
        '''Refresh tokens for the active QuickBooks connection.''' 
        connection = self._oauth_service.get_active_connection(db, environment)
        if connection is None: 
            raise QuickbooksIntegrationError('No active QuickBooks connection found.', 404) 
 
        try: 
            token_payload = self._oauth_service.refresh_tokens( 
                realm_id=connection.realm_id, 
                refresh_token=self._oauth_service.decrypt_stored_token(
                    connection.refresh_token
                ),
                environment=connection.environment,
            ) 
            return self._oauth_service.upsert_connection( 
                db=db, 
                token_payload=token_payload, 
                connected_by_user_id=current_user.internal_user_id, 
                environment=connection.environment,
            ) 
        except QuickbooksOAuthError as exc: 
            raise QuickbooksIntegrationError(str(exc), 502) from exc

    def disconnect_connection(
        self,
        db: Session,
        current_user: InternalUser,
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksConnection:
        """Deactivate the current QuickBooks connection locally."""
        connection = self._oauth_service.get_active_connection(db, environment)
        if connection is None:
            raise QuickbooksIntegrationError("No active QuickBooks connection found.", 404)

        now = datetime.now(UTC)
        connection.is_active = False
        connection.disconnected_at = now
        connection.updated_at = now
        connection.connected_by_user_id = current_user.internal_user_id

        db.add(connection)
        db.commit()
        db.refresh(connection)
        return connection
 
    def run_health_check( 
        self, 
        quickbooks_client: QuickbooksClient, 
        environment: QuickbooksEnvironment | None = None,
    ) -> QuickbooksHealthCheckResult: 
        '''Check QuickBooks API reachability using stored credentials.''' 
        checked_at = datetime.now(UTC) 
        try: 
            connection = quickbooks_client.get_active_connection(environment)
        except QuickbooksClientError: 
            return QuickbooksHealthCheckResult( 
                healthy=False, 
                checked_at=checked_at, 
                detail='No active QuickBooks connection found.', 
            ) 
 
        try: 
            company_info = quickbooks_client.get_company_info(environment)
            connection = quickbooks_client.get_active_connection(environment)
        except QuickbooksClientError as exc: 
            return QuickbooksHealthCheckResult( 
                healthy=False, 
                checked_at=checked_at, 
                detail='QuickBooks health check failed.', 
                error_detail=exc.detail, 
                connection=connection, 
            ) 
 
        return QuickbooksHealthCheckResult( 
            healthy=True, 
            checked_at=checked_at, 
            detail='QuickBooks credentials are valid and the API is reachable.', 
            company_info=company_info, 
            connection=connection, 
        )

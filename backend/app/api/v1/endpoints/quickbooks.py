from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_quickbooks_bill_payment_sync_service,
    get_quickbooks_bill_create_service,
    get_quickbooks_bill_sync_service,
    get_quickbooks_client,
    get_quickbooks_hourly_sync_service,
    get_quickbooks_vendor_create_service,
    get_quickbooks_worker_create_service,
    get_quickbooks_worker_sync_service,
    get_quickbooks_integration_service,
    get_quickbooks_sync_monitor_service,
    get_quickbooks_purchase_order_create_service,
    get_quickbooks_purchase_order_sync_service,
    get_quickbooks_vendor_sync_service,
    require_super_admin,
)
from app.db.session import get_db_session
from app.integrations.quickbooks.services import (
    QuickbooksIntegrationError,
    QuickbooksIntegrationService,
)
from app.models.internal_user import InternalUser
from app.schemas.quickbooks import (
    QuickbooksAuthorizationUrlResponse,
    QuickbooksBillCreateRequest,
    QuickbooksConnectionResponse,
    QuickbooksConnectionStatusResponse,
    QuickbooksDebugEnvironmentPayload,
    QuickbooksDebugObjectByIdResponse,
    QuickbooksDebugObjectEnvironmentPayload,
    QuickbooksDebugObjectsResponse,
    QuickbooksVendorCreateRequest,
    QuickbooksVendorCreateResponse,
    QuickbooksVendorCreateResultItem,
    QuickbooksWorkerCreateRequest,
    QuickbooksWorkerCreateResponse,
    QuickbooksWorkerCreateResultItem,
    QuickbooksHealthResponse,
    QuickbooksPurchaseOrderCreateRequest,
    QuickbooksPurchaseOrderCreateStructuredRequest,
    QuickbooksPurchaseOrderCreateStructuredResponse,
    QuickbooksRawPayloadRequest,
    QuickbooksRawPayloadResponse,
    QuickbooksSyncMonitorResponse,
    QuickbooksSyncSchedulerResponse,
    QuickbooksSyncResponse,
)
from app.services.quickbooks_client import QuickbooksClient, QuickbooksClientError
from app.services.quickbooks_bill_payment_sync import QuickbooksBillPaymentSyncService
from app.services.quickbooks_bill_create import QuickbooksBillCreateService
from app.services.quickbooks_bill_sync import QuickbooksBillSyncService
from app.services.quickbooks_hourly_sync import QuickbooksHourlySyncService
from app.services.quickbooks_purchase_order_sync import QuickbooksPurchaseOrderSyncService
from app.services.quickbooks_purchase_order_create import QuickbooksPurchaseOrderCreateService
from app.services.quickbooks_sync_monitor import QuickbooksSyncMonitorService
from app.services.quickbooks_vendor_create import QuickbooksVendorCreateService
from app.services.quickbooks_vendor_sync import QuickbooksVendorSyncService
from app.services.quickbooks_worker_create import QuickbooksWorkerCreateService
from app.services.quickbooks_worker_sync import QuickbooksWorkerSyncService

router = APIRouter()

QUICKBOOKS_DEBUG_ENTITY_QUERIES: dict[str, tuple[str, str]] = {
    "vendors": ("Vendor", "SELECT * FROM Vendor MAXRESULTS {max_results}"),
    "items": (
        "Item",
        "SELECT * FROM Item WHERE Type = 'Service' MAXRESULTS {max_results}",
    ),
    "purchase_orders": (
        "PurchaseOrder",
        "SELECT * FROM PurchaseOrder MAXRESULTS {max_results}",
    ),
    "bills": ("Bill", "SELECT * FROM Bill MAXRESULTS {max_results}"),
}

QUICKBOOKS_DEBUG_ENTITY_PATHS: dict[str, tuple[str, str]] = {
    "vendors": ("Vendor", "/vendor/{object_id}"),
    "items": ("Item", "/item/{object_id}"),
    "purchase_orders": ("PurchaseOrder", "/purchaseorder/{object_id}"),
    "bills": ("Bill", "/bill/{object_id}"),
}


def _fetch_quickbooks_debug_objects_for_environment(
    *,
    environment: Literal["sandbox", "production"],
    entity_name: str,
    query_text: str,
    quickbooks_client: QuickbooksClient,
) -> QuickbooksDebugEnvironmentPayload:
    try:
        connection = quickbooks_client.get_active_connection(environment)
        payload = quickbooks_client.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path="/query",
            query={"query": query_text},
            environment=environment,
        )
    except QuickbooksClientError as exc:
        return QuickbooksDebugEnvironmentPayload(
            environment=environment,
            connected=False,
            error_detail=exc.detail,
        )

    query_response = payload.get("QueryResponse", {}) if isinstance(payload, dict) else {}
    raw_rows = query_response.get(entity_name, []) if isinstance(query_response, dict) else []
    if isinstance(raw_rows, dict):
        raw_rows = [raw_rows]
    if not isinstance(raw_rows, list):
        raw_rows = []

    rows = [row for row in raw_rows if isinstance(row, dict)]
    return QuickbooksDebugEnvironmentPayload(
        environment=environment,
        connected=True,
        realm_id=connection.realm_id,
        query=query_text,
        count=len(rows),
        data=rows,
    )


def _normalize_quickbooks_debug_object_id(object_id: str | None) -> str | None:
    if object_id is None:
        return None

    normalized = object_id.strip()
    if not normalized:
        return None

    if any(character in normalized for character in ("/", "\\", "?", "#", "&")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="QuickBooks Id may not contain path or query characters.",
        )

    return normalized


def _fetch_quickbooks_debug_object_by_id_for_environment(
    *,
    environment: Literal["sandbox", "production"],
    object_id: str | None,
    path_template: str,
    minor_version: int,
    quickbooks_client: QuickbooksClient,
) -> QuickbooksDebugObjectEnvironmentPayload:
    if object_id is None:
        return QuickbooksDebugObjectEnvironmentPayload(
            environment=environment,
            connected=False,
            error_detail=f"Enter a QuickBooks Id to fetch from {environment}.",
        )

    company_path = path_template.format(object_id=object_id)
    try:
        connection = quickbooks_client.get_active_connection(environment)
        payload = quickbooks_client.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path=company_path,
            query={"minorversion": minor_version},
            environment=environment,
        )
    except QuickbooksClientError as exc:
        return QuickbooksDebugObjectEnvironmentPayload(
            environment=environment,
            connected=False,
            object_id=object_id,
            company_path=company_path,
            error_detail=exc.detail,
        )

    return QuickbooksDebugObjectEnvironmentPayload(
        environment=environment,
        connected=True,
        realm_id=connection.realm_id,
        object_id=object_id,
        company_path=company_path,
        data=payload if isinstance(payload, dict) else {"response": payload},
    )


def _build_scheduler_response(
    hourly_sync_service: QuickbooksHourlySyncService,
) -> QuickbooksSyncSchedulerResponse:
    return QuickbooksSyncSchedulerResponse(
        enabled=hourly_sync_service.is_enabled_by_config,
        paused=hourly_sync_service.is_paused,
        running=hourly_sync_service.is_running,
        can_start=hourly_sync_service.is_configured,
        minute=hourly_sync_service.minute,
        entities=hourly_sync_service.entities,
        next_run_at=hourly_sync_service.next_run_at,
    )


def _raise_http_for_integration_error(exc: QuickbooksIntegrationError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get(
    "/connect",
    summary="Start QuickBooks OAuth flow",
    response_model=QuickbooksAuthorizationUrlResponse | None,
)
def connect_quickbooks(
    response_mode: Literal["redirect", "json"] = Query(default="redirect"),
    environment: Literal["sandbox", "production"] | None = Query(default=None),
    current_user: InternalUser = Depends(require_super_admin),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> RedirectResponse | QuickbooksAuthorizationUrlResponse:
    try:
        authorization_url = integration_service.build_authorization_url(
            current_user,
            environment,
        )
    except QuickbooksIntegrationError as exc:
        _raise_http_for_integration_error(exc)

    if response_mode == "json":
        return QuickbooksAuthorizationUrlResponse(authorization_url=authorization_url)

    return RedirectResponse(
        url=authorization_url,
        status_code=status.HTTP_307_TEMPORARY_REDIRECT,
    )


@router.get(
    "/status",
    response_model=QuickbooksConnectionStatusResponse,
    summary="Get QuickBooks connection status",
)
def get_quickbooks_connection_status(
    environment: Literal["sandbox", "production"] | None = Query(default=None),
    db: Session = Depends(get_db_session),
    _current_user: InternalUser = Depends(require_super_admin),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> QuickbooksConnectionStatusResponse:
    connection = integration_service.get_connection_status(db, environment)

    if connection is None:
        return QuickbooksConnectionStatusResponse(connected=False, connection=None)

    return QuickbooksConnectionStatusResponse(
        connected=True,
        connection=QuickbooksConnectionResponse.model_validate(
            connection, from_attributes=True
        ),
    )


@router.get(
    "/callback",
    response_model=QuickbooksConnectionResponse,
    summary="Complete QuickBooks OAuth flow",
)
def quickbooks_callback(
    code: str = Query(...),
    realm_id: str = Query(..., alias="realmId"),
    state: str = Query(...),
    db: Session = Depends(get_db_session),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> QuickbooksConnectionResponse:
    try:
        connection = integration_service.complete_oauth_callback(
            db=db,
            code=code,
            realm_id=realm_id,
            state=state,
        )
    except QuickbooksIntegrationError as exc:
        _raise_http_for_integration_error(exc)

    return QuickbooksConnectionResponse.model_validate(connection, from_attributes=True)


@router.post(
    "/refresh-token",
    response_model=QuickbooksConnectionResponse,
    summary="Refresh QuickBooks OAuth tokens",
)
def refresh_quickbooks_token(
    environment: Literal["sandbox", "production"] | None = Query(default=None),
    db: Session = Depends(get_db_session),
    current_user: InternalUser = Depends(require_super_admin),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> QuickbooksConnectionResponse:
    try:
        connection = integration_service.refresh_connection(
            db,
            current_user,
            environment,
        )
    except QuickbooksIntegrationError as exc:
        _raise_http_for_integration_error(exc)

    return QuickbooksConnectionResponse.model_validate(connection, from_attributes=True)


@router.post(
    "/disconnect",
    response_model=QuickbooksConnectionResponse,
    summary="Disconnect the active QuickBooks connection",
)
def disconnect_quickbooks(
    environment: Literal["sandbox", "production"] | None = Query(default=None),
    db: Session = Depends(get_db_session),
    current_user: InternalUser = Depends(require_super_admin),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> QuickbooksConnectionResponse:
    try:
        connection = integration_service.disconnect_connection(
            db,
            current_user,
            environment,
        )
    except QuickbooksIntegrationError as exc:
        _raise_http_for_integration_error(exc)

    return QuickbooksConnectionResponse.model_validate(connection, from_attributes=True)


@router.get(
    "/monitor",
    response_model=QuickbooksSyncMonitorResponse,
    summary="Get QuickBooks sync monitor data for the internal workspace",
)
def get_quickbooks_sync_monitor(
    _current_user: InternalUser = Depends(require_super_admin),
    sync_monitor_service: QuickbooksSyncMonitorService = Depends(
        get_quickbooks_sync_monitor_service
    ),
) -> QuickbooksSyncMonitorResponse:
    snapshot = sync_monitor_service.get_monitor_snapshot()
    return QuickbooksSyncMonitorResponse.model_validate(snapshot)


@router.post(
    "/scheduler/start",
    response_model=QuickbooksSyncSchedulerResponse,
    summary="Start the QuickBooks hourly sync scheduler",
)
async def start_quickbooks_scheduler(
    _current_user: InternalUser = Depends(require_super_admin),
    hourly_sync_service: QuickbooksHourlySyncService = Depends(
        get_quickbooks_hourly_sync_service
    ),
) -> QuickbooksSyncSchedulerResponse:
    if not hourly_sync_service.is_configured:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="QuickBooks hourly sync is disabled by configuration.",
        )

    await hourly_sync_service.resume(reset_interval=True)
    return _build_scheduler_response(hourly_sync_service)


@router.post(
    "/scheduler/stop",
    response_model=QuickbooksSyncSchedulerResponse,
    summary="Stop the QuickBooks hourly sync scheduler",
)
async def stop_quickbooks_scheduler(
    _current_user: InternalUser = Depends(require_super_admin),
    hourly_sync_service: QuickbooksHourlySyncService = Depends(
        get_quickbooks_hourly_sync_service
    ),
) -> QuickbooksSyncSchedulerResponse:
    await hourly_sync_service.pause()
    return _build_scheduler_response(hourly_sync_service)


@router.get(
    "/health",
    response_model=QuickbooksHealthResponse,
    summary="Verify QuickBooks connectivity with stored credentials",
)
def get_quickbooks_health(
    environment: Literal["sandbox", "production"] | None = Query(default=None),
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
    integration_service: QuickbooksIntegrationService = Depends(
        get_quickbooks_integration_service
    ),
) -> QuickbooksHealthResponse:
    result = integration_service.run_health_check(quickbooks_client, environment)
    return QuickbooksHealthResponse(
        healthy=result.healthy,
        checked_at=result.checked_at,
        detail=result.detail,
        error_detail=result.error_detail,
        company_info=result.company_info,
        connection=QuickbooksConnectionResponse.model_validate(
            result.connection, from_attributes=True
        )
        if result.connection
        else None,
    )


@router.get(
    "/debug/objects",
    response_model=QuickbooksDebugObjectsResponse,
    summary="Fetch read-only QuickBooks object samples for sandbox and production",
)
def get_quickbooks_debug_objects(
    entity: Literal["vendors", "items", "purchase_orders", "bills"] = Query(
        default="vendors"
    ),
    max_results: int = Query(default=1, ge=1, le=10),
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksDebugObjectsResponse:
    entity_name, query_template = QUICKBOOKS_DEBUG_ENTITY_QUERIES[entity]
    query_text = query_template.format(max_results=max_results)

    return QuickbooksDebugObjectsResponse(
        entity_key=entity,
        entity_name=entity_name,
        max_results=max_results,
        sandbox=_fetch_quickbooks_debug_objects_for_environment(
            environment="sandbox",
            entity_name=entity_name,
            query_text=query_text,
            quickbooks_client=quickbooks_client,
        ),
        production=_fetch_quickbooks_debug_objects_for_environment(
            environment="production",
            entity_name=entity_name,
            query_text=query_text,
            quickbooks_client=quickbooks_client,
        ),
    )


@router.get(
    "/debug/object",
    response_model=QuickbooksDebugObjectByIdResponse,
    summary="Fetch read-only QuickBooks objects by Id for sandbox and production",
)
def get_quickbooks_debug_object_by_id(
    entity: Literal["vendors", "items", "purchase_orders", "bills"] = Query(
        default="vendors"
    ),
    sandbox_id: str | None = Query(default=None, max_length=64),
    production_id: str | None = Query(default=None, max_length=64),
    minor_version: int = Query(default=75, ge=1, le=75),
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksDebugObjectByIdResponse:
    entity_name, path_template = QUICKBOOKS_DEBUG_ENTITY_PATHS[entity]
    normalized_sandbox_id = _normalize_quickbooks_debug_object_id(sandbox_id)
    normalized_production_id = _normalize_quickbooks_debug_object_id(production_id)

    if normalized_sandbox_id is None and normalized_production_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter at least one sandbox or production QuickBooks Id.",
        )

    return QuickbooksDebugObjectByIdResponse(
        entity_key=entity,
        entity_name=entity_name,
        minor_version=minor_version,
        sandbox=_fetch_quickbooks_debug_object_by_id_for_environment(
            environment="sandbox",
            object_id=normalized_sandbox_id,
            path_template=path_template,
            minor_version=minor_version,
            quickbooks_client=quickbooks_client,
        ),
        production=_fetch_quickbooks_debug_object_by_id_for_environment(
            environment="production",
            object_id=normalized_production_id,
            path_template=path_template,
            minor_version=minor_version,
            quickbooks_client=quickbooks_client,
        ),
    )


@router.post(
    "/vendors",
    response_model=QuickbooksVendorCreateResponse,
    summary="Create vendors directly in the connected QuickBooks realm",
)
def create_quickbooks_vendors(
    payload: QuickbooksVendorCreateRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    vendor_create_service: QuickbooksVendorCreateService = Depends(
        get_quickbooks_vendor_create_service
    ),
) -> QuickbooksVendorCreateResponse:
    try:
        result = vendor_create_service.create_vendors(vendors=payload.vendors)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    created_items: list[QuickbooksVendorCreateResultItem] = []
    for response in result.created:
        vendor_payload = response.get("Vendor", {})
        if not isinstance(vendor_payload, dict):
            vendor_payload = {}
        created_items.append(
            QuickbooksVendorCreateResultItem(
                qb_vendor_id=vendor_payload.get("Id"),
                display_name=vendor_payload.get("DisplayName"),
                company_name=vendor_payload.get("CompanyName"),
                sync_token=vendor_payload.get("SyncToken"),
                data=response,
            )
        )

    return QuickbooksVendorCreateResponse(
        realm_id=result.realm_id,
        created=created_items,
    )


@router.post(
    "/items/workers",
    response_model=QuickbooksWorkerCreateResponse,
    summary="Create worker service items directly in the connected QuickBooks realm",
)
def create_quickbooks_worker_items(
    payload: QuickbooksWorkerCreateRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    worker_create_service: QuickbooksWorkerCreateService = Depends(
        get_quickbooks_worker_create_service
    ),
) -> QuickbooksWorkerCreateResponse:
    try:
        result = worker_create_service.create_workers(workers=payload.workers)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    created_items = [
        QuickbooksWorkerCreateResultItem.model_validate(item) for item in result.created
    ]
    return QuickbooksWorkerCreateResponse(
        realm_id=result.realm_id,
        created=created_items,
    )


@router.post(
    "/sync/items/workers",
    response_model=QuickbooksSyncResponse,
    summary="Sync worker items from QuickBooks into the portal",
)
def sync_quickbooks_workers(
    full_sync: bool = Query(
        default=False,
        description="When true, fetch all worker items instead of only recently changed records.",
    ),
    _current_user: InternalUser = Depends(require_super_admin),
    worker_sync_service: QuickbooksWorkerSyncService = Depends(
        get_quickbooks_worker_sync_service
    ),
) -> QuickbooksSyncResponse:
    try:
        result = worker_sync_service.sync_workers(full_sync=full_sync)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksSyncResponse(
        sync_run_id=result.sync_run_id,
        realm_id=result.realm_id,
        entity_name=result.entity_name,
        trigger_source=result.trigger_source,
        status=result.status,
        started_at=result.started_at,
        finished_at=result.finished_at,
        records_fetched=result.records_fetched,
        records_inserted=result.records_inserted,
        records_updated=result.records_updated,
        records_deleted=result.records_deleted,
    )


@router.post(
    "/sync/vendors",
    response_model=QuickbooksSyncResponse,
    summary="Sync vendors from QuickBooks into the portal",
)
def sync_quickbooks_vendors(
    full_sync: bool = Query(
        default=False,
        description="When true, fetch all vendors instead of only recently changed records.",
    ),
    _current_user: InternalUser = Depends(require_super_admin),
    vendor_sync_service: QuickbooksVendorSyncService = Depends(
        get_quickbooks_vendor_sync_service
    ),
) -> QuickbooksSyncResponse:
    try:
        result = vendor_sync_service.sync_vendors(full_sync=full_sync)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksSyncResponse(
        sync_run_id=result.sync_run_id,
        realm_id=result.realm_id,
        entity_name=result.entity_name,
        trigger_source=result.trigger_source,
        status=result.status,
        started_at=result.started_at,
        finished_at=result.finished_at,
        records_fetched=result.records_fetched,
        records_inserted=result.records_inserted,
        records_updated=result.records_updated,
        records_deleted=result.records_deleted,
    )


@router.post(
    "/purchase-orders",
    response_model=QuickbooksPurchaseOrderCreateStructuredResponse,
    summary="Create a QuickBooks purchase order with worker-linked lines",
)
def create_quickbooks_purchase_order(
    payload: QuickbooksPurchaseOrderCreateStructuredRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    purchase_order_create_service: QuickbooksPurchaseOrderCreateService = Depends(
        get_quickbooks_purchase_order_create_service
    ),
) -> QuickbooksPurchaseOrderCreateStructuredResponse:
    try:
        result = purchase_order_create_service.create_purchase_order(payload=payload)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return QuickbooksPurchaseOrderCreateStructuredResponse(
        realm_id=result.realm_id,
        created=result.created,
    )


@router.post(
    "/sync/purchase-orders",
    response_model=QuickbooksSyncResponse,
    summary="Sync purchase orders from QuickBooks into the portal",
)
def sync_quickbooks_purchase_orders(
    full_sync: bool = Query(
        default=False,
        description="When true, fetch all purchase orders instead of only recently changed records.",
    ),
    _current_user: InternalUser = Depends(require_super_admin),
    purchase_order_sync_service: QuickbooksPurchaseOrderSyncService = Depends(
        get_quickbooks_purchase_order_sync_service
    ),
) -> QuickbooksSyncResponse:
    try:
        result = purchase_order_sync_service.sync_purchase_orders(full_sync=full_sync)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return QuickbooksSyncResponse(
        sync_run_id=result.sync_run_id,
        realm_id=result.realm_id,
        entity_name=result.entity_name,
        trigger_source=result.trigger_source,
        status=result.status,
        started_at=result.started_at,
        finished_at=result.finished_at,
        records_fetched=result.records_fetched,
        records_inserted=result.records_inserted,
        records_updated=result.records_updated,
        records_deleted=result.records_deleted,
    )


@router.post(
    "/sync/bills",
    response_model=QuickbooksSyncResponse,
    summary="Sync bills from QuickBooks into the portal",
)
def sync_quickbooks_bills(
    full_sync: bool = Query(
        default=False,
        description="When true, fetch all bills instead of only recently changed records.",
    ),
    _current_user: InternalUser = Depends(require_super_admin),
    bill_sync_service: QuickbooksBillSyncService = Depends(
        get_quickbooks_bill_sync_service
    ),
) -> QuickbooksSyncResponse:
    try:
        result = bill_sync_service.sync_bills(full_sync=full_sync)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return QuickbooksSyncResponse(
        sync_run_id=result.sync_run_id,
        realm_id=result.realm_id,
        entity_name=result.entity_name,
        trigger_source=result.trigger_source,
        status=result.status,
        started_at=result.started_at,
        finished_at=result.finished_at,
        records_fetched=result.records_fetched,
        records_inserted=result.records_inserted,
        records_updated=result.records_updated,
        records_deleted=result.records_deleted,
    )


@router.post(
    "/bills/raw",
    response_model=QuickbooksRawPayloadResponse,
    summary="Create a raw QuickBooks bill in the connected realm",
)
def create_raw_quickbooks_bill(
    payload: QuickbooksBillCreateRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    bill_create_service: QuickbooksBillCreateService = Depends(
        get_quickbooks_bill_create_service
    ),
) -> QuickbooksRawPayloadResponse:
    try:
        result = bill_create_service.create_bill(payload=payload.payload)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return QuickbooksRawPayloadResponse(realm_id=result.realm_id, data=result.created)


@router.post(
    "/sync/bill-payments",
    response_model=QuickbooksSyncResponse,
    summary="Sync bill payments from QuickBooks into the portal",
)
def sync_quickbooks_bill_payments(
    full_sync: bool = Query(
        default=False,
        description="When true, fetch all bill payments instead of only recently changed records.",
    ),
    _current_user: InternalUser = Depends(require_super_admin),
    bill_payment_sync_service: QuickbooksBillPaymentSyncService = Depends(
        get_quickbooks_bill_payment_sync_service
    ),
) -> QuickbooksSyncResponse:
    try:
        result = bill_payment_sync_service.sync_bill_payments(full_sync=full_sync)
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return QuickbooksSyncResponse(
        sync_run_id=result.sync_run_id,
        realm_id=result.realm_id,
        entity_name=result.entity_name,
        trigger_source=result.trigger_source,
        status=result.status,
        started_at=result.started_at,
        finished_at=result.finished_at,
        records_fetched=result.records_fetched,
        records_inserted=result.records_inserted,
        records_updated=result.records_updated,
        records_deleted=result.records_deleted,
    )


@router.post(
    "/purchase-orders/raw",
    response_model=QuickbooksRawPayloadResponse,
    summary="Create a raw QuickBooks purchase order in the connected realm",
)
def create_raw_quickbooks_purchase_order(
    payload: QuickbooksPurchaseOrderCreateRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksRawPayloadResponse:
    try:
        connection = quickbooks_client.get_active_connection()
        response = quickbooks_client.request_company_json(
            method="POST",
            realm_id=connection.realm_id,
            company_path="/purchaseorder",
            json_body=payload.payload,
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksRawPayloadResponse(realm_id=connection.realm_id, data=response)


@router.post(
    "/items/raw",
    response_model=QuickbooksRawPayloadResponse,
    summary="Create or update a raw QuickBooks item in the connected realm",
)
def create_or_update_raw_quickbooks_item(
    payload: QuickbooksRawPayloadRequest,
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksRawPayloadResponse:
    try:
        connection = quickbooks_client.get_active_connection()
        response = quickbooks_client.request_company_json(
            method="POST",
            realm_id=connection.realm_id,
            company_path="/item",
            json_body=payload.payload,
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksRawPayloadResponse(realm_id=connection.realm_id, data=response)


@router.get(
    "/items/{item_id}/raw",
    response_model=QuickbooksRawPayloadResponse,
    summary="Fetch a raw QuickBooks item from the connected realm",
)
def get_raw_quickbooks_item(
    item_id: str,
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksRawPayloadResponse:
    try:
        connection = quickbooks_client.get_active_connection()
        response = quickbooks_client.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path=f"/item/{item_id}",
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksRawPayloadResponse(realm_id=connection.realm_id, data=response)


@router.get(
    "/purchase-orders/{purchase_order_id}/raw",
    response_model=QuickbooksRawPayloadResponse,
    summary="Fetch a raw QuickBooks purchase order from the connected realm",
)
def get_raw_quickbooks_purchase_order(
    purchase_order_id: str,
    _current_user: InternalUser = Depends(require_super_admin),
    quickbooks_client: QuickbooksClient = Depends(get_quickbooks_client),
) -> QuickbooksRawPayloadResponse:
    try:
        connection = quickbooks_client.get_active_connection()
        response = quickbooks_client.request_company_json(
            method="GET",
            realm_id=connection.realm_id,
            company_path=f"/purchaseorder/{purchase_order_id}",
        )
    except QuickbooksClientError as exc:
        raise HTTPException(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            detail=exc.detail,
        ) from exc

    return QuickbooksRawPayloadResponse(realm_id=connection.realm_id, data=response)

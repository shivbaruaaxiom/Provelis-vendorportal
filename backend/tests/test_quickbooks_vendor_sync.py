from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import (
    get_quickbooks_client,
    get_quickbooks_purchase_order_create_service,
    get_quickbooks_vendor_create_service,
    get_quickbooks_worker_create_service,
    get_quickbooks_worker_sync_service,
    get_quickbooks_purchase_order_sync_service,
    get_quickbooks_vendor_sync_service,
)
from app.main import app
from app.models.enums import (
    InternalUserRole,
    MatchStatus,
    PurchaseOrderLineStatus,
    PurchaseOrderStatus,
    QuickbooksSyncStatus,
    QuickbooksSyncTriggerSource,
    VendorPaymentReleaseBasis,
    VendorStatus,
    VendorTermsSource,
)
from app.models.quickbooks_purchase_order import QuickbooksPurchaseOrder
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.vendor_terms import VendorTerms
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.models.worker import Worker
from app.schemas.quickbooks import (
    QuickbooksPurchaseOrderCreateStructuredRequest,
    QuickbooksPurchaseOrderLineCreateInput,
    QuickbooksVendorCreateInput,
    QuickbooksWorkerCreateInput,
)
from app.services.quickbooks_purchase_order_create import QuickbooksPurchaseOrderCreateService
from app.services.quickbooks_vendor_create import QuickbooksVendorCreateService
from app.services.quickbooks_purchase_order_sync import QuickbooksPurchaseOrderSyncService
from app.services.quickbooks_sync import QuickbooksSyncRunner
from app.services.quickbooks_vendor_sync import QuickbooksVendorSyncService
from app.services.quickbooks_worker_create import QuickbooksWorkerCreateService
from app.services.quickbooks_worker_sync import QuickbooksWorkerSyncService


class DummyConnection:
    def __init__(self, realm_id: str = "realm-123", environment: str = "sandbox") -> None:
        self.realm_id = realm_id
        self.environment = environment


class StubQuickbooksClient:
    def __init__(
        self,
        vendor_batches: list[list[dict[str, object]]],
        raw_purchase_order_response: dict[str, object] | None = None,
        purchase_order_batches: list[list[dict[str, object]]] | None = None,
        vendor_create_responses: list[dict[str, object]] | None = None,
        item_create_responses: list[dict[str, object]] | None = None,
        item_batches: list[list[dict[str, object]]] | None = None,
        purchase_order_create_response: dict[str, object] | None = None,
        term_batches: list[list[dict[str, object]]] | None = None,
        environment: str = "sandbox",
    ) -> None:
        self._connection = DummyConnection(environment=environment)
        self._vendor_batches = vendor_batches
        self.requests: list[dict[str, object]] = []
        self._raw_purchase_order_response = raw_purchase_order_response or {
            "PurchaseOrder": {"Id": "259"}
        }
        self._purchase_order_batches = purchase_order_batches or []
        self._vendor_create_responses = vendor_create_responses or []
        self._item_create_responses = item_create_responses or []
        self._item_batches = item_batches or []
        self._purchase_order_create_response = (
            purchase_order_create_response or self._raw_purchase_order_response
        )
        self._term_batches = term_batches or []

    def get_active_connection(self) -> DummyConnection:
        return self._connection

    def request_company_json(self, **kwargs):
        self.requests.append(kwargs)
        company_path = kwargs.get("company_path")
        if company_path == "/vendor":
            create_index = len(
                [request for request in self.requests if request.get("company_path") == "/vendor"]
            ) - 1
            if create_index < len(self._vendor_create_responses):
                return self._vendor_create_responses[create_index]
            return {"Vendor": {"Id": str(create_index + 1)}}
        if company_path == "/item":
            create_index = len(
                [request for request in self.requests if request.get("company_path") == "/item"]
            ) - 1
            if create_index < len(self._item_create_responses):
                return self._item_create_responses[create_index]
            return {"Item": {"Id": str(create_index + 100), "Name": "Worker Item"}}
        if company_path == "/purchaseorder":
            return self._purchase_order_create_response
        if isinstance(company_path, str) and company_path.startswith("/purchaseorder"):
            return self._raw_purchase_order_response
        if company_path == "/query":
            query = kwargs.get("query", {}).get("query", "")
            if isinstance(query, str) and "PurchaseOrder" in query:
                batch_index = len(
                    [
                        request
                        for request in self.requests
                        if request.get("company_path") == "/query"
                        and "PurchaseOrder" in str(request.get("query", {}).get("query", ""))
                    ]
                ) - 1
                purchase_orders = (
                    self._purchase_order_batches[batch_index]
                    if batch_index < len(self._purchase_order_batches)
                    else []
                )
                return {"QueryResponse": {"PurchaseOrder": purchase_orders}}
            if isinstance(query, str) and "Item" in query:
                batch_index = len(
                    [
                        request
                        for request in self.requests
                        if request.get("company_path") == "/query"
                        and "Item" in str(request.get("query", {}).get("query", ""))
                    ]
                ) - 1
                items = self._item_batches[batch_index] if batch_index < len(self._item_batches) else []
                return {"QueryResponse": {"Item": items}}
            if isinstance(query, str) and "Term" in query:
                batch_index = len(
                    [
                        request
                        for request in self.requests
                        if request.get("company_path") == "/query"
                        and "Term" in str(request.get("query", {}).get("query", ""))
                    ]
                ) - 1
                terms = self._term_batches[batch_index] if batch_index < len(self._term_batches) else []
                return {"QueryResponse": {"Term": terms}}
        batch_index = len(self.requests) - 1
        vendors = self._vendor_batches[batch_index] if batch_index < len(self._vendor_batches) else []
        return {"QueryResponse": {"Vendor": vendors}}


class FakeQuery:
    def __init__(self, session: FakeSession, model) -> None:
        self._session = session
        self._model = model
        self._criteria = []

    def filter(self, *criteria) -> FakeQuery:
        self._criteria.extend(criteria)
        return self

    def first(self):
        store = self._session.store[self._model]
        if self._model is Vendor:
            qb_vendor_id = self._extract_value("qb_vendor_id")
            for item in store:
                if item.qb_vendor_id == qb_vendor_id:
                    return item
            return None

        if self._model is Worker:
            qb_item_id = self._extract_value("qb_item_id")
            external_worker_id = self._extract_value("external_worker_id")
            for item in self.all():
                if qb_item_id is not None and item.qb_item_id == qb_item_id:
                    return item
                if (
                    external_worker_id is not None
                    and item.external_worker_id == external_worker_id
                ):
                    return item
            return None

        if self._model is QuickbooksPurchaseOrder:
            qb_po_id = self._extract_value("qb_po_id")
            for item in self.all():
                if item.qb_po_id == qb_po_id:
                    return item
            return None

        if self._model is QuickbooksPurchaseOrderLine:
            qb_po_line_id = self._extract_value("qb_po_line_id")
            for item in self.all():
                if item.qb_po_line_id == qb_po_line_id:
                    return item
            return None

        if self._model is QuickbooksSyncState:
            realm_id = self._extract_value("realm_id")
            entity_name = self._extract_value("entity_name")
            for item in store:
                if item.realm_id == realm_id and item.entity_name == entity_name:
                    return item
            return None

        if self._model is VendorTerms:
            vendor_id = self._extract_value("vendor_id")
            for item in store:
                if vendor_id is None or item.vendor_id == vendor_id:
                    return item
            return None

        return store[0] if store else None

    def all(self):
        store = self._session.store[self._model]
        return [item for item in store if self._matches(item)]

    def delete(self, synchronize_session=None):
        del synchronize_session
        store = self._session.store[self._model]
        doomed = [item for item in list(store) if self._matches(item)]
        for item in doomed:
            store.remove(item)
        return len(doomed)

    def _extract_value(self, field_name: str):
        for criterion in self._criteria:
            if getattr(criterion.left, "key", None) == field_name:
                return criterion.right.value
        return None

    def _matches(self, item) -> bool:
        for criterion in self._criteria:
            field_name = getattr(getattr(criterion, "left", None), "key", None)
            if field_name is None or not hasattr(item, field_name):
                continue
            item_value = getattr(item, field_name)
            criterion_value = self._criterion_value(criterion)
            operator_name = getattr(getattr(criterion, "operator", None), "__name__", "")
            if operator_name in {"eq", "__eq__"} and item_value != criterion_value:
                return False
            if operator_name == "in_op" and item_value not in criterion_value:
                return False
            if operator_name in {"is_not", "isnot"} and item_value is criterion_value:
                return False
        return True

    @staticmethod
    def _criterion_value(criterion):
        right = getattr(criterion, "right", None)
        if hasattr(right, "value"):
            return right.value
        if str(right).upper() == "NULL":
            return None
        return right


class FakeSession:
    def __init__(self) -> None:
        self.store = {
            Vendor: [],
            Worker: [],
            QuickbooksPurchaseOrder: [],
            QuickbooksPurchaseOrderLine: [],
            VendorTerms: [],
            QuickbooksSyncState: [],
            QuickbooksSyncRun: [],
        }
        self.commits = 0
        self.rollbacks = 0

    def query(self, model):
        return FakeQuery(self, model)

    def get(self, model, primary_key):
        for item in self.store.get(model, []):
            for attr_name in ("vendor_id", "worker_id"):
                if getattr(item, attr_name, None) == primary_key:
                    return item
        return None

    def add(self, instance) -> None:
        bucket = self.store[type(instance)]
        if instance not in bucket:
            bucket.append(instance)

    def delete(self, instance) -> None:
        bucket = self.store[type(instance)]
        if instance in bucket:
            bucket.remove(instance)

    def commit(self) -> None:
        self.commits += 1

    def flush(self) -> None:
        for worker in self.store.get(Worker, []):
            if getattr(worker, "worker_id", None) is None:
                worker.worker_id = uuid4()

    def rollback(self) -> None:
        self.rollbacks += 1


class StubVendorSyncService:
    def sync_vendors(self, *, full_sync: bool = False):
        del full_sync
        now = datetime.now(UTC)
        from app.services.quickbooks_sync import QuickbooksSyncResult

        return QuickbooksSyncResult(
            sync_run_id=str(uuid4()),
            realm_id="realm-123",
            entity_name="Vendor",
            trigger_source=QuickbooksSyncTriggerSource.MANUAL,
            status=QuickbooksSyncStatus.SUCCESS,
            started_at=now,
            finished_at=now,
            records_fetched=2,
            records_inserted=2,
            records_updated=0,
            records_deleted=0,
        )


class StubPurchaseOrderSyncService:
    def sync_purchase_orders(self, *, full_sync: bool = False):
        del full_sync
        now = datetime.now(UTC)
        from app.services.quickbooks_sync import QuickbooksSyncResult

        return QuickbooksSyncResult(
            sync_run_id=str(uuid4()),
            realm_id="realm-123",
            entity_name="PurchaseOrder",
            trigger_source=QuickbooksSyncTriggerSource.MANUAL,
            status=QuickbooksSyncStatus.SUCCESS,
            started_at=now,
            finished_at=now,
            records_fetched=1,
            records_inserted=1,
            records_updated=0,
            records_deleted=0,
        )


class StubPurchaseOrderCreateService:
    def create_purchase_order(self, *, payload):
        from app.services.quickbooks_purchase_order_create import (
            QuickbooksPurchaseOrderCreateStructuredResult,
        )

        assert len(payload.lines) == 1
        return QuickbooksPurchaseOrderCreateStructuredResult(
            realm_id="realm-123",
            created={
                "qb_po_id": "9001",
                "qb_po_line_ids": ["9001:1"],
                "data": {"PurchaseOrder": {"Id": "9001"}},
            },
        )


class StubVendorCreateService:
    def create_vendors(self, *, vendors):
        from app.services.quickbooks_vendor_create import QuickbooksVendorCreateResult

        assert len(vendors) == 2
        return QuickbooksVendorCreateResult(
            realm_id="realm-123",
            created=[
                {
                    "Vendor": {
                        "Id": "501",
                        "DisplayName": "Super Soft Solutions",
                        "CompanyName": "Super Soft Solutions",
                        "SyncToken": "0",
                    }
                },
                {
                    "Vendor": {
                        "Id": "502",
                        "DisplayName": "STVS Technologies",
                        "CompanyName": "STVS Technologies",
                        "SyncToken": "0",
                    }
                },
            ],
        )


class StubWorkerCreateService:
    def create_workers(self, *, workers):
        from app.services.quickbooks_worker_create import QuickbooksWorkerCreateResult

        assert len(workers) == 1
        return QuickbooksWorkerCreateResult(
            realm_id="realm-123",
            created=[
                {
                    "worker_id": str(uuid4()),
                    "vendor_id": str(workers[0].vendor_id),
                    "qb_item_id": "701",
                    "qb_item_name": workers[0].display_name,
                    "external_worker_id": workers[0].external_worker_id,
                    "data": {"Item": {"Id": "701", "Name": workers[0].display_name}},
                }
            ],
        )


class StubWorkerSyncService:
    def sync_workers(self, *, full_sync: bool = False):
        del full_sync
        now = datetime.now(UTC)
        from app.services.quickbooks_sync import QuickbooksSyncResult

        return QuickbooksSyncResult(
            sync_run_id=str(uuid4()),
            realm_id="realm-123",
            entity_name="Item",
            trigger_source=QuickbooksSyncTriggerSource.MANUAL,
            status=QuickbooksSyncStatus.SUCCESS,
            started_at=now,
            finished_at=now,
            records_fetched=3,
            records_inserted=3,
            records_updated=0,
            records_deleted=0,
        )


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def test_vendor_sync_service_inserts_vendors_and_records_sync_state() -> None:
    session = FakeSession()
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "30",
                    "DisplayName": "Books by Bessie",
                    "CompanyName": "Books by Bessie",
                    "Active": True,
                    "SyncToken": "0",
                    "AcctNum": "1345",
                    "PrimaryEmailAddr": {"Address": "books@intuit.com"},
                    "PrimaryPhone": {"FreeFormNumber": "(650) 555-7745"},
                    "MetaData": {
                        "CreateTime": "2014-09-12T10:07:56-07:00",
                        "LastUpdatedTime": "2014-09-17T11:13:46-07:00",
                    },
                }
            ]
        ]
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    assert result.records_updated == 0
    assert len(session.store[Vendor]) == 1
    assert session.store[Vendor][0].vendor_name == "Books by Bessie"
    assert session.store[Vendor][0].qb_primary_email == "books@intuit.com"
    assert session.store[Vendor][0].qb_environment == "sandbox"
    assert session.store[Vendor][0].qb_realm_id == "realm-123"
    assert session.store[Vendor][0].status == VendorStatus.ACTIVE
    assert len(session.store[QuickbooksSyncRun]) == 1
    assert session.store[QuickbooksSyncRun][0].status == QuickbooksSyncStatus.SUCCESS
    assert session.store[QuickbooksSyncRun][0].qb_environment == "sandbox"
    assert len(session.store[QuickbooksSyncState]) == 1
    assert session.store[QuickbooksSyncState][0].last_status == QuickbooksSyncStatus.SUCCESS
    assert session.store[QuickbooksSyncState][0].qb_environment == "sandbox"


def test_vendor_sync_service_updates_existing_vendor() -> None:
    session = FakeSession()
    existing_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="30",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Old Vendor Name",
        status=VendorStatus.ACTIVE,
    )
    session.add(existing_vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "30",
                    "DisplayName": "Books by Bessie",
                    "CompanyName": "Books by Bessie LLC",
                    "Active": False,
                    "SyncToken": "2",
                }
            ]
        ]
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_inserted == 0
    assert result.records_updated == 1
    assert existing_vendor.vendor_name == "Books by Bessie"
    assert existing_vendor.qb_company_name == "Books by Bessie LLC"
    assert existing_vendor.qb_sync_token == "2"
    assert existing_vendor.status == VendorStatus.INACTIVE


def test_vendor_sync_service_uses_incremental_query_after_successful_sync() -> None:
    session = FakeSession()
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="Vendor",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[[]],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_fetched == 0
    vendor_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "SELECT * FROM Vendor" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE MetaData.LastUpdatedTime >=" in vendor_query
    assert "2026-05-14T11:50:00Z" in vendor_query
    assert not any(
        request.get("company_path") == "/query"
        and "SELECT * FROM Term" in str(request.get("query", {}).get("query", ""))
        for request in quickbooks_client.requests
    )


def test_vendor_sync_service_can_force_full_query_after_successful_sync() -> None:
    session = FakeSession()
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="Vendor",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[[]],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors(full_sync=True)

    assert result.records_fetched == 0
    vendor_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "SELECT * FROM Vendor" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE MetaData.LastUpdatedTime" not in vendor_query


def test_vendor_sync_service_mirrors_vendor_terms_from_term_ref() -> None:
    session = FakeSession()
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "30",
                    "DisplayName": "Books by Bessie",
                    "Active": True,
                    "SyncToken": "0",
                    "TermRef": {"value": "3", "name": "Net 30"},
                    "MetaData": {
                        "CreateTime": "2026-04-01T10:07:56+00:00",
                        "LastUpdatedTime": "2026-04-08T11:13:46+00:00",
                    },
                }
            ]
        ],
        term_batches=[
            [
                {
                    "Id": "3",
                    "Name": "Net 30",
                    "DueDays": 30,
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    service.sync_vendors()

    assert len(session.store[VendorTerms]) == 1
    vendor_term = session.store[VendorTerms][0]
    assert vendor_term.source == VendorTermsSource.QB_MIRROR
    assert vendor_term.payment_terms_text == "Net 30"
    assert vendor_term.payment_terms_days == 30
    assert vendor_term.payment_release_basis == VendorPaymentReleaseBasis.RECEIPT_OF_INVOICE
    assert session.store[Vendor][0].payment_terms_text == "Net 30"


def test_vendor_sync_service_maps_production_vendor_fields() -> None:
    session = FakeSession()
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "9",
                    "DisplayName": "Abdul Rahman Raafat Zaki Metwaly",
                    "CompanyName": "16846181 Canada Inc.",
                    "Active": True,
                    "SyncToken": "0",
                    "PrimaryEmailAddr": {"Address": "abdul.metwaly@gmail.com"},
                    "TermRef": {"value": "2", "name": "Due on receipt"},
                    "CurrencyRef": {"value": "CAD", "name": "Canadian Dollar"},
                    "T4AEligible": True,
                    "T5018Eligible": False,
                }
            ]
        ],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    service.sync_vendors()

    vendor = session.store[Vendor][0]
    assert vendor.qb_environment == "production"
    assert vendor.qb_realm_id == "realm-123"
    assert vendor.qb_primary_email == "abdul.metwaly@gmail.com"
    assert vendor.payment_terms_text == "Due on receipt"
    assert vendor.currency_code == "CAD"
    assert vendor.qb_t4a_eligible is True
    assert vendor.qb_t5018_eligible is False


def test_vendor_sync_service_keeps_local_vendors_missing_from_quickbooks() -> None:
    session = FakeSession()
    stale_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="30",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Stale Vendor",
        status=VendorStatus.ACTIVE,
    )
    current_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="31",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Current Vendor",
        status=VendorStatus.ACTIVE,
    )
    session.add(stale_vendor)
    session.add(current_vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "31",
                    "DisplayName": "Current Vendor",
                    "CompanyName": "Current Vendor LLC",
                    "Active": True,
                    "SyncToken": "1",
                }
            ]
        ]
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_deleted == 0
    assert [vendor.qb_vendor_id for vendor in session.store[Vendor]] == ["30", "31"]


def test_vendor_sync_service_does_not_touch_other_environment_vendors() -> None:
    session = FakeSession()
    sandbox_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="30",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Sandbox Vendor",
        status=VendorStatus.ACTIVE,
    )
    stale_production_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="40",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Stale Production Vendor",
        status=VendorStatus.ACTIVE,
    )
    current_production_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="31",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Old Production Name",
        status=VendorStatus.ACTIVE,
    )
    session.add(sandbox_vendor)
    session.add(stale_production_vendor)
    session.add(current_production_vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "31",
                    "DisplayName": "Current Production Vendor",
                    "CompanyName": "Current Production Vendor LLC",
                    "Active": True,
                    "SyncToken": "1",
                }
            ]
        ],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_deleted == 0
    assert sandbox_vendor in session.store[Vendor]
    assert stale_production_vendor in session.store[Vendor]
    assert current_production_vendor in session.store[Vendor]
    assert current_production_vendor.vendor_name == "Current Production Vendor"
    assert current_production_vendor.qb_environment == "production"
    assert current_production_vendor.qb_realm_id == "realm-123"
    assert session.store[QuickbooksSyncRun][0].qb_environment == "production"
    assert session.store[QuickbooksSyncState][0].qb_environment == "production"


def test_vendor_sync_service_does_not_touch_other_realm_vendors() -> None:
    session = FakeSession()
    other_realm_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="31",
        qb_realm_id="realm-other",
        qb_environment="production",
        vendor_name="Other Realm Vendor",
        status=VendorStatus.ACTIVE,
    )
    current_realm_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="31",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Current Realm Old Name",
        status=VendorStatus.ACTIVE,
    )
    session.add(other_realm_vendor)
    session.add(current_realm_vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[
            [
                {
                    "Id": "31",
                    "DisplayName": "Current Realm Vendor",
                    "CompanyName": "Current Realm Vendor LLC",
                    "Active": True,
                    "SyncToken": "1",
                }
            ]
        ],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksVendorSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_vendors()

    assert result.records_deleted == 0
    assert other_realm_vendor.vendor_name == "Other Realm Vendor"
    assert current_realm_vendor.vendor_name == "Current Realm Vendor"


def test_sync_vendors_endpoint_returns_manual_sync_result(client: TestClient) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_vendor_sync_service] = (
        lambda: StubVendorSyncService()
    )

    response = client.post("/api/v1/integrations/qb/sync/vendors")

    assert response.status_code == 200
    payload = response.json()
    assert payload["entity_name"] == "Vendor"
    assert payload["status"] == "SUCCESS"
    assert payload["records_inserted"] == 2


def test_vendor_create_service_builds_quickbooks_payloads() -> None:
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        vendor_create_responses=[
            {
                "Vendor": {
                    "Id": "501",
                    "DisplayName": "Super Soft Solutions",
                    "CompanyName": "Super Soft Solutions",
                    "SyncToken": "0",
                }
            }
        ],
    )
    service = QuickbooksVendorCreateService(quickbooks_client=quickbooks_client)

    result = service.create_vendors(
        vendors=[
            QuickbooksVendorCreateInput(
                vendor_name="Super Soft Solutions",
                primary_email="billing@supersoft.example",
                primary_phone="(650) 555-0101",
                account_number="VEN-001",
                bill_addr={
                    "line1": "Super Soft Solutions",
                    "city": "San Jose",
                    "country": "U.S.A",
                    "country_sub_division_code": "CA",
                    "postal_code": "95110",
                },
            )
        ]
    )

    assert result.realm_id == "realm-123"
    request_payload = quickbooks_client.requests[0]["json_body"]
    assert request_payload["DisplayName"] == "Super Soft Solutions"
    assert request_payload["CompanyName"] == "Super Soft Solutions"
    assert request_payload["PrintOnCheckName"] == "Super Soft Solutions"
    assert request_payload["PrimaryEmailAddr"]["Address"] == "billing@supersoft.example"
    assert request_payload["AcctNum"] == "VEN-001"
    assert request_payload["BillAddr"]["City"] == "San Jose"


def test_create_vendors_endpoint_returns_created_quickbooks_vendors(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_vendor_create_service] = (
        lambda: StubVendorCreateService()
    )

    response = client.post(
        "/api/v1/integrations/qb/vendors",
        json={
            "vendors": [
                {"vendor_name": "Super Soft Solutions"},
                {"vendor_name": "STVS Technologies"},
            ]
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["realm_id"] == "realm-123"
    assert [item["qb_vendor_id"] for item in payload["created"]] == ["501", "502"]
    assert payload["created"][0]["display_name"] == "Super Soft Solutions"


def test_worker_create_service_creates_qbo_item_and_local_worker() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_create_responses=[
            {
                "Item": {
                    "Id": "701",
                    "Name": "Balakrishna, Sumati",
                    "FullyQualifiedName": "Balakrishna, Sumati",
                    "SyncToken": "0",
                    "IncomeAccountRef": {"value": "4000"},
                    "ExpenseAccountRef": {"value": "5000"},
                    "TaxCodeRef": {"value": "NON"},
                }
            }
        ],
    )
    service = QuickbooksWorkerCreateService(
        db=session,
        quickbooks_client=quickbooks_client,
    )

    result = service.create_workers(
        workers=[
            QuickbooksWorkerCreateInput(
                vendor_id=vendor.vendor_id,
                display_name="Balakrishna, Sumati",
                external_worker_id="CGEMWK00106602",
                work_order_id="WO-1001",
                default_pay_rate="60.00",
                default_bill_rate="76.00",
                income_account_ref="4000",
                expense_account_ref="5000",
            )
        ]
    )

    assert result.realm_id == "realm-123"
    request_payload = quickbooks_client.requests[0]["json_body"]
    assert request_payload["Type"] == "Service"
    assert request_payload["UnitPrice"] == 76.0
    assert request_payload["PurchaseCost"] == 60.0
    assert "WORKER ID: CGEMWK00106602" in request_payload["Description"]
    assert "PreferredVendorRef" not in request_payload
    assert "PurchaseDesc" not in request_payload
    assert "TaxCodeRef" not in request_payload
    assert len(session.store[Worker]) == 1
    worker = session.store[Worker][0]
    assert worker.qb_item_id == "701"
    assert worker.vendor_id == vendor.vendor_id
    assert worker.external_worker_id == "CGEMWK00106602"
    assert "VENDOR: TechSource Staffing" in (worker.notes or "")


def test_create_workers_endpoint_returns_created_worker_items(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    vendor_id = uuid4()
    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_worker_create_service] = (
        lambda: StubWorkerCreateService()
    )

    response = client.post(
        "/api/v1/integrations/qb/items/workers",
        json={
            "workers": [
                {
                    "vendor_id": str(vendor_id),
                    "display_name": "Balakrishna, Sumati",
                    "external_worker_id": "CGEMWK00106602",
                    "income_account_ref": "4000",
                }
            ]
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["realm_id"] == "realm-123"
    assert payload["created"][0]["qb_item_id"] == "701"
    assert payload["created"][0]["external_worker_id"] == "CGEMWK00106602"


def test_worker_sync_service_inserts_workers_from_items() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "701",
                    "Name": "Balakrishna, Sumati - CGEMWK00106602",
                    "FullyQualifiedName": "Balakrishna, Sumati - CGEMWK00106602",
                    "Description": "Balakrishna, Sumati - Consulting Services | WORKER ID: CGEMWK00106602 | WORK ORDER: WO-CGEM-1001",
                    "Type": "Service",
                    "Active": True,
                    "SyncToken": "0",
                    "UnitPrice": 76,
                    "PurchaseCost": 60,
                    "PreferredVendorRef": {"value": "59"},
                    "IncomeAccountRef": {"value": "79"},
                    "ExpenseAccountRef": {"value": "80"},
                    "MetaData": {
                        "CreateTime": "2026-03-31T01:10:00-07:00",
                        "LastUpdatedTime": "2026-03-31T01:10:05-07:00",
                    },
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    query_text = quickbooks_client.requests[0]["query"]["query"]
    assert "WHERE Type = 'Service'" in query_text
    assert "Description LIKE" not in query_text
    assert len(session.store[Worker]) == 1
    worker = session.store[Worker][0]
    assert worker.vendor_id == vendor.vendor_id
    assert worker.qb_item_id == "701"
    assert worker.qb_realm_id == "realm-123"
    assert worker.qb_environment == "sandbox"
    assert worker.qb_fully_qualified_name == "Balakrishna, Sumati - CGEMWK00106602"
    assert worker.display_name == "Balakrishna, Sumati"
    assert worker.first_name == "Sumati"
    assert worker.last_name == "Balakrishna"
    assert worker.external_worker_id == "CGEMWK00106602"
    assert worker.default_bill_rate == 76
    assert worker.default_pay_rate == 60


def test_worker_sync_service_uses_incremental_query_after_successful_sync() -> None:
    session = FakeSession()
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="Item",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[[]],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 0
    item_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "SELECT * FROM Item" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE Type = 'Service'" in item_query
    assert "AND Active = true" in item_query
    assert "AND MetaData.LastUpdatedTime >=" in item_query
    assert "2026-05-14T11:50:00Z" in item_query


def test_worker_sync_service_can_force_full_query_after_successful_sync() -> None:
    session = FakeSession()
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="Item",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[[]],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers(full_sync=True)

    assert result.records_fetched == 0
    item_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "SELECT * FROM Item" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE Type = 'Service'" in item_query
    assert "AND Active = true" in item_query
    assert "MetaData.LastUpdatedTime" not in item_query


def test_worker_sync_service_preserves_historical_worker_on_external_id_name_conflict() -> None:
    session = FakeSession()
    existing_worker = Worker(
        worker_id=uuid4(),
        external_worker_id="CGEMWK00106607",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        first_name="Sneha",
        last_name="Iyer",
        display_name="Iyer, Sneha",
    )
    existing_worker.invoice_lines = [
        VendorInvoiceLine(
            invoice_line_id=uuid4(),
            invoice_id=uuid4(),
            worker_id=existing_worker.worker_id,
            candidate_name_snapshot="Iyer, Sneha",
            hours_billed="40.00",
            pay_rate="70.00",
            line_amount="2800.00",
            match_status=MatchStatus.MATCHED,
        )
    ]
    session.add(existing_worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "777",
                    "Name": "Khan, Imran - CGEMWK00106607",
                    "FullyQualifiedName": "Khan, Imran - CGEMWK00106607",
                    "Description": "Khan, Imran - Consulting Services | WORKER ID: CGEMWK00106607 | WORK ORDER: WO-CGEM-1007",
                    "Type": "Service",
                    "Active": True,
                    "SyncToken": "0",
                    "UnitPrice": 88,
                    "PurchaseCost": 70,
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    assert len(session.store[Worker]) == 2
    assert existing_worker.external_worker_id is None
    assert existing_worker.qb_item_id is None
    assert existing_worker.qb_realm_id is None
    assert existing_worker.qb_environment is None
    synced_worker = next(
        worker for worker in session.store[Worker] if worker is not existing_worker
    )
    assert synced_worker.external_worker_id == "CGEMWK00106607"
    assert synced_worker.qb_item_id == "777"
    assert synced_worker.qb_realm_id == "realm-123"
    assert synced_worker.qb_environment == "sandbox"
    assert synced_worker.display_name == "Khan, Imran"
    assert synced_worker.first_name == "Imran"
    assert synced_worker.last_name == "Khan"


def test_worker_sync_service_prefers_qb_item_match_and_detaches_stale_external_id_owner() -> None:
    session = FakeSession()
    qb_worker = Worker(
        worker_id=uuid4(),
        qb_item_id="20",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        external_worker_id=None,
        first_name="Someone",
        last_name="Old",
        display_name="Old, Someone",
    )
    stale_external_worker = Worker(
        worker_id=uuid4(),
        qb_item_id=None,
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        external_worker_id="CGEMWK00106602",
        first_name="Rahul",
        last_name="Sharma",
        display_name="Sharma, Rahul",
    )
    stale_external_worker.invoice_lines = [
        VendorInvoiceLine(
            invoice_line_id=uuid4(),
            invoice_id=uuid4(),
            worker_id=stale_external_worker.worker_id,
            candidate_name_snapshot="Sharma, Rahul",
            hours_billed="40.00",
            pay_rate="60.00",
            line_amount="2400.00",
            match_status=MatchStatus.MATCHED,
        )
    ]
    session.add(qb_worker)
    session.add(stale_external_worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "20",
                    "Name": "Balakrishna, Sumati - CGEMWK00106602",
                    "FullyQualifiedName": "Balakrishna, Sumati - CGEMWK00106602",
                    "Description": "Balakrishna, Sumati - Consulting Services | WORKER ID: CGEMWK00106602 | WORK ORDER: WO-CGEM-1001",
                    "Type": "Service",
                    "Active": True,
                    "SyncToken": "0",
                    "UnitPrice": 76,
                    "PurchaseCost": 60,
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 1
    assert result.records_inserted == 0
    assert result.records_updated == 1
    assert qb_worker.external_worker_id == "CGEMWK00106602"
    assert qb_worker.display_name == "Balakrishna, Sumati"
    assert qb_worker.first_name == "Sumati"
    assert qb_worker.last_name == "Balakrishna"
    assert stale_external_worker.external_worker_id is None
    assert stale_external_worker.qb_item_id is None
    assert stale_external_worker.qb_realm_id is None
    assert stale_external_worker.qb_environment is None


def test_worker_sync_service_preserves_existing_vendor_link_when_item_lacks_preferred_vendor() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    existing_worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        external_worker_id="CGEMWK00106602",
        first_name="Sumati",
        last_name="Balakrishna",
        display_name="Balakrishna, Sumati",
        qb_item_id="701",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        qb_item_name="Balakrishna, Sumati - CGEMWK00106602",
        default_bill_rate="76.00",
        default_pay_rate="60.00",
    )
    session.add(existing_worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "701",
                    "Name": "Balakrishna, Sumati - CGEMWK00106602",
                    "FullyQualifiedName": "Balakrishna, Sumati - CGEMWK00106602",
                    "Description": "Balakrishna, Sumati - Consulting Services | WORKER ID: CGEMWK00106602 | WORK ORDER: WO-CGEM-1001",
                    "Type": "Service",
                    "Active": True,
                    "SyncToken": "1",
                    "UnitPrice": 80,
                    "PurchaseCost": 62,
                    "IncomeAccountRef": {"value": "79"},
                    "ExpenseAccountRef": {"value": "80"},
                    "MetaData": {
                        "CreateTime": "2026-03-31T01:10:00-07:00",
                        "LastUpdatedTime": "2026-04-15T01:10:05-07:00",
                    },
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 1
    assert result.records_updated == 1
    assert existing_worker.vendor_id == vendor.vendor_id
    assert existing_worker.default_bill_rate == 80
    assert existing_worker.default_pay_rate == 62


def test_worker_sync_service_mirrors_items_without_worker_marker() -> None:
    session = FakeSession()
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "888",
                    "Name": "Gure, Yasin - Rebate",
                    "Description": "Gure, Yasin - Rebate Consulting Services",
                    "Type": "Service",
                    "Active": True,
                    "SubItem": True,
                    "ParentRef": {"value": "7", "name": "CG Rebate Provision"},
                    "Level": 1,
                    "FullyQualifiedName": "CG Rebate Provision:Gure, Yasin - Rebate",
                    "UnitPrice": 2.28,
                    "PurchaseCost": 0,
                    "IncomeAccountRef": {"value": "70", "name": "Rebate A/c"},
                    "SalesTaxCodeRef": {"value": "6", "name": "HST ON"},
                    "SalesTaxIncluded": False,
                    "PurchaseTaxIncluded": False,
                    "SyncToken": "0",
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    assert len(session.store[Worker]) == 1
    worker = session.store[Worker][0]
    assert worker.external_worker_id is None
    assert worker.display_name == "Gure, Yasin"
    assert worker.qb_item_id == "888"
    assert worker.qb_realm_id == "realm-123"
    assert worker.qb_environment == "sandbox"
    assert worker.qb_sub_item is True
    assert worker.qb_parent_item_ref == "7"
    assert worker.qb_parent_item_name == "CG Rebate Provision"
    assert worker.qb_level == 1
    assert worker.qb_fully_qualified_name == "CG Rebate Provision:Gure, Yasin - Rebate"
    assert worker.qb_income_account_ref == "70"
    assert worker.qb_tax_code_ref == "6"
    assert worker.qb_sales_tax_code_ref == "6"
    assert worker.qb_sales_tax_included is False
    assert worker.qb_purchase_tax_included is False


def test_worker_sync_service_does_not_touch_other_environment_or_realm_workers() -> None:
    session = FakeSession()
    sandbox_worker = Worker(
        worker_id=uuid4(),
        qb_item_id="701",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        external_worker_id="CGEMWK00106602",
        display_name="Sandbox Worker",
        qb_active=True,
    )
    other_realm_worker = Worker(
        worker_id=uuid4(),
        qb_item_id="702",
        qb_realm_id="realm-other",
        qb_environment="production",
        display_name="Other Realm Worker",
        qb_active=True,
    )
    stale_production_worker = Worker(
        worker_id=uuid4(),
        qb_item_id="703",
        qb_realm_id="realm-123",
        qb_environment="production",
        display_name="Stale Production Worker",
        qb_active=True,
    )
    session.add(sandbox_worker)
    session.add(other_realm_worker)
    session.add(stale_production_worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        item_batches=[
            [
                {
                    "Id": "704",
                    "Name": "Current, Production",
                    "Description": "Current, Production Consulting Services",
                    "Type": "Service",
                    "Active": True,
                    "SyncToken": "0",
                }
            ]
        ],
        environment="production",
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksWorkerSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_workers()

    assert result.records_inserted == 1
    assert result.records_deleted == 0
    assert sandbox_worker.qb_active is True
    assert other_realm_worker.qb_active is True
    assert stale_production_worker.qb_active is True
    inserted_worker = next(
        worker for worker in session.store[Worker] if worker.qb_item_id == "704"
    )
    assert inserted_worker.qb_environment == "production"
    assert inserted_worker.qb_realm_id == "realm-123"


def test_purchase_order_create_service_creates_qbo_po_and_local_records() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        external_worker_id="CGEMWK00106602",
        display_name="Balakrishna, Sumati",
        qb_item_id="20",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        purchase_order_create_response={
            "PurchaseOrder": {
                "Id": "9001",
                "DocNumber": "PO-2026-0001",
                "SyncToken": "0",
                "TotalAmt": 2400,
                "POStatus": "Open",
                "Line": [
                    {
                        "Id": "1",
                        "LineNum": 1,
                        "Amount": 2400,
                        "Description": "Balakrishna, Sumati | WORKER ID: CGEMWK00106602 | WEEK: 2026-02-02 to 2026-02-08",
                        "DetailType": "ItemBasedExpenseLineDetail",
                    }
                ],
                "MetaData": {
                    "CreateTime": "2026-03-31T01:30:00-07:00",
                    "LastUpdatedTime": "2026-03-31T01:30:05-07:00",
                },
            }
        },
    )
    service = QuickbooksPurchaseOrderCreateService(
        db=session,
        quickbooks_client=quickbooks_client,
    )

    result = service.create_purchase_order(
        payload=QuickbooksPurchaseOrderCreateStructuredRequest(
            vendor_id=vendor.vendor_id,
            po_number="PO-2026-0001",
            private_note="Seeded test PO",
            lines=[
                QuickbooksPurchaseOrderLineCreateInput(
                    worker_id=worker.worker_id,
                    work_order_id="WO-CGEM-1001",
                    hours_authorized="40.00",
                    pay_rate="60.00",
                    week_start="2026-02-02",
                    week_end="2026-02-08",
                )
            ],
        )
    )

    assert result.realm_id == "realm-123"
    request_payload = quickbooks_client.requests[0]["json_body"]
    assert request_payload["VendorRef"]["value"] == "59"
    line_detail = request_payload["Line"][0]["ItemBasedExpenseLineDetail"]
    assert line_detail["ItemRef"]["value"] == "20"
    assert line_detail["Qty"] == 40.0
    assert line_detail["UnitPrice"] == 60.0
    assert len(session.store[QuickbooksPurchaseOrder]) == 1
    assert len(session.store[QuickbooksPurchaseOrderLine]) == 1
    assert session.store[QuickbooksPurchaseOrderLine][0].worker_id == worker.worker_id
    assert session.store[QuickbooksPurchaseOrderLine][0].work_order_id == "WO-CGEM-1001"


def test_create_purchase_order_endpoint_returns_created_po(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    vendor_id = uuid4()
    worker_id = uuid4()
    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_purchase_order_create_service] = (
        lambda: StubPurchaseOrderCreateService()
    )

    response = client.post(
        "/api/v1/integrations/qb/purchase-orders",
        json={
            "vendor_id": str(vendor_id),
            "po_number": "PO-2026-0001",
            "lines": [
                {
                    "worker_id": str(worker_id),
                    "work_order_id": "WO-CGEM-1001",
                    "hours_authorized": 40,
                    "pay_rate": 60,
                }
            ],
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["realm_id"] == "realm-123"
    assert payload["created"]["qb_po_id"] == "9001"
    assert payload["created"]["qb_po_line_ids"] == ["9001:1"]


def test_sync_workers_endpoint_returns_manual_sync_result(client: TestClient) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_worker_sync_service] = (
        lambda: StubWorkerSyncService()
    )

    response = client.post("/api/v1/integrations/qb/sync/items/workers")

    assert response.status_code == 200
    payload = response.json()
    assert payload["entity_name"] == "Item"
    assert payload["status"] == "SUCCESS"
    assert payload["records_inserted"] == 3


def test_purchase_order_sync_service_inserts_headers_and_lines() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="46",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Norton Lumber and Building Materials",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        purchase_order_batches=[
            [
                {
                    "Id": "125",
                    "DocNumber": "1004",
                    "SyncToken": "1",
                    "TxnDate": "2026-02-18",
                    "TotalAmt": 205,
                    "POStatus": "Closed",
                    "VendorRef": {
                        "value": "46",
                        "name": "Norton Lumber and Building Materials",
                    },
                    "VendorAddr": {"Line1": "Julie Norton"},
                    "ShipAddr": {"Line1": "Craig's Design and Landscaping Services"},
                    "MetaData": {
                        "CreateTime": "2026-02-18T13:10:14-08:00",
                        "LastUpdatedTime": "2026-02-18T13:10:36-08:00",
                    },
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": "Fountain Pump",
                            "Amount": 80,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "11", "name": "Pump"},
                                "Qty": 8,
                                "UnitPrice": 10,
                                "TaxCodeRef": {"value": "NON"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    assert len(session.store[QuickbooksPurchaseOrder]) == 1
    assert session.store[QuickbooksPurchaseOrder][0].qb_po_id == "sandbox|realm-123|125"
    assert session.store[QuickbooksPurchaseOrder][0].qb_object_id == "125"
    assert session.store[QuickbooksPurchaseOrder][0].qb_realm_id == "realm-123"
    assert session.store[QuickbooksPurchaseOrder][0].qb_environment == "sandbox"
    assert session.store[QuickbooksPurchaseOrder][0].status == PurchaseOrderStatus.CLOSED
    assert len(session.store[QuickbooksPurchaseOrderLine]) == 1
    assert (
        session.store[QuickbooksPurchaseOrderLine][0].qb_po_line_id
        == "sandbox|realm-123|125:1"
    )
    assert session.store[QuickbooksPurchaseOrderLine][0].qb_line_object_id == "1"
    assert session.store[QuickbooksPurchaseOrderLine][0].qb_realm_id == "realm-123"
    assert session.store[QuickbooksPurchaseOrderLine][0].qb_environment == "sandbox"
    assert session.store[QuickbooksPurchaseOrderLine][0].line_status == PurchaseOrderLineStatus.CLOSED
    assert session.store[QuickbooksPurchaseOrderLine][0].qb_item_ref == "11"


def test_purchase_order_sync_service_is_idempotent_for_unchanged_payloads() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="46",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Norton Lumber and Building Materials",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    raw_po = {
        "Id": "125",
        "DocNumber": "1004",
        "SyncToken": "1",
        "TxnDate": "2026-02-18",
        "TotalAmt": 205,
        "POStatus": "Closed",
        "VendorRef": {
            "value": "46",
            "name": "Norton Lumber and Building Materials",
        },
        "Line": [
            {
                "Id": "1",
                "LineNum": 1,
                "Description": "Fountain Pump",
                "Amount": 80,
                "DetailType": "ItemBasedExpenseLineDetail",
                "ItemBasedExpenseLineDetail": {
                    "ItemRef": {"value": "11", "name": "Pump"},
                    "Qty": 8,
                    "UnitPrice": 10,
                    "TaxCodeRef": {"value": "NON"},
                },
            }
        ],
    }

    first_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[[raw_po]],
    )
    first_service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=first_client,
        sync_runner=QuickbooksSyncRunner(db=session, quickbooks_client=first_client),
    )
    first_result = first_service.sync_purchase_orders()

    second_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[[raw_po]],
    )
    second_service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=second_client,
        sync_runner=QuickbooksSyncRunner(db=session, quickbooks_client=second_client),
    )
    second_result = second_service.sync_purchase_orders()

    assert first_result.records_inserted == 1
    assert first_result.records_updated == 0
    assert second_result.records_inserted == 0
    assert second_result.records_updated == 0
    assert len(session.store[QuickbooksPurchaseOrder]) == 1
    assert len(session.store[QuickbooksPurchaseOrderLine]) == 1


def test_purchase_order_sync_service_uses_incremental_query_after_successful_sync() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="46",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Norton Lumber and Building Materials",
        status=VendorStatus.ACTIVE,
    )
    session.add(vendor)
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="PurchaseOrder",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[[]],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_fetched == 0
    po_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "PurchaseOrder" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE MetaData.LastUpdatedTime >=" in po_query
    assert "2026-05-14T11:50:00Z" in po_query


def test_purchase_order_sync_service_can_force_full_query_after_successful_sync() -> None:
    session = FakeSession()
    sync_state = QuickbooksSyncState(
        sync_state_id=uuid4(),
        realm_id="realm-123",
        entity_name="PurchaseOrder",
        qb_environment="production",
        last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
        last_status=QuickbooksSyncStatus.SUCCESS,
    )
    session.add(sync_state)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[[]],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders(full_sync=True)

    assert result.records_fetched == 0
    po_query = next(
        request["query"]["query"]
        for request in quickbooks_client.requests
        if request.get("company_path") == "/query"
        and "PurchaseOrder" in str(request.get("query", {}).get("query", ""))
    )
    assert "WHERE MetaData.LastUpdatedTime" not in po_query


def test_purchase_order_sync_service_enriches_worker_and_week_fields() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        external_worker_id="CGEMWK00106602",
        display_name="Balakrishna, Sumati",
        qb_item_id="20",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        purchase_order_batches=[
            [
                {
                    "Id": "145",
                    "DocNumber": "PO-CGEMWK00106602",
                    "SyncToken": "0",
                    "TxnDate": "2026-02-08",
                    "TotalAmt": 2400,
                    "POStatus": "Open",
                    "PrivateNote": (
                        "Weekly vendor liability for Balakrishna, Sumati | "
                        "WORKER ID: CGEMWK00106602 | WORK ORDER: WO-CGEM-1001 | "
                        "WEEK: 2026-02-02 to 2026-02-08"
                    ),
                    "VendorRef": {
                        "value": "59",
                        "name": "TechSource Staffing",
                    },
                    "MetaData": {
                        "CreateTime": "2026-03-31T02:37:32-07:00",
                        "LastUpdatedTime": "2026-03-31T02:37:32-07:00",
                    },
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": (
                                "Balakrishna, Sumati | WORKER ID: CGEMWK00106602 | "
                                "WEEK: 2026-02-02 to 2026-02-08 | 40.00 hrs x 60.00"
                            ),
                            "Amount": 2400,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "20", "name": worker.display_name},
                                "Qty": 40,
                                "UnitPrice": 60,
                                "TaxCodeRef": {"value": "NON"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.worker_id == worker.worker_id
    assert line.candidate_name_snapshot == "Balakrishna, Sumati"
    assert str(line.week_start) == "2026-02-02"
    assert str(line.week_end) == "2026-02-08"
    assert line.external_worker_id == "CGEMWK00106602"
    assert line.work_order_id == "WO-CGEM-1001"


def test_purchase_order_sync_service_backfills_missing_worker_vendor_from_po() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="TechSource Staffing",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=None,
        display_name="Balakrishna, Sumati",
        qb_item_id="20",
        qb_realm_id="realm-123",
        qb_environment="production",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "Id": "145",
                    "DocNumber": "PO-145",
                    "TxnDate": "2026-02-08",
                    "TotalAmt": 2400,
                    "POStatus": "Open",
                    "VendorRef": {"value": "59", "name": vendor.vendor_name},
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": "Balakrishna, Sumati - 02/02-02/08/2026",
                            "Amount": 2400,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "20", "name": worker.display_name},
                                "Qty": 40,
                                "UnitPrice": 60,
                                "TaxCodeRef": {"value": "6"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_inserted == 1
    assert worker.vendor_id == vendor.vendor_id
    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.vendor_id == vendor.vendor_id
    assert line.worker_id == worker.worker_id


def test_purchase_order_sync_service_preserves_conflicting_worker_vendor() -> None:
    session = FakeSession()
    existing_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="41",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Existing Vendor",
        status=VendorStatus.ACTIVE,
    )
    po_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="PO Vendor",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=existing_vendor.vendor_id,
        display_name="Balakrishna, Sumati",
        qb_item_id="20",
        qb_realm_id="realm-123",
        qb_environment="production",
    )
    session.add(existing_vendor)
    session.add(po_vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "Id": "146",
                    "DocNumber": "PO-146",
                    "TxnDate": "2026-02-08",
                    "TotalAmt": 2400,
                    "POStatus": "Open",
                    "VendorRef": {"value": "59", "name": po_vendor.vendor_name},
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": "Balakrishna, Sumati - 02/02-02/08/2026",
                            "Amount": 2400,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "20", "name": worker.display_name},
                                "Qty": 40,
                                "UnitPrice": 60,
                                "TaxCodeRef": {"value": "6"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_inserted == 1
    assert worker.vendor_id == existing_vendor.vendor_id
    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.vendor_id == po_vendor.vendor_id
    assert line.worker_id == worker.worker_id


def test_purchase_order_sync_service_parses_production_cross_year_week_fields() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="19",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Reimma Ventures Ltd.",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        display_name="Sulaimon, Olatoye Ibrahim",
        qb_item_id="18",
        qb_realm_id="realm-123",
        qb_environment="production",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "Id": "1182",
                    "DocNumber": "1182",
                    "TxnDate": "2029-01-04",
                    "CurrencyRef": {"value": "CAD"},
                    "POStatus": "Closed",
                    "VendorRef": {"value": "19", "name": vendor.vendor_name},
                    "TotalAmt": 1800,
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": (
                                "Rahman, Muhammad Saad - Consulting Services - "
                                "12/29-01/04/2029"
                            ),
                            "Amount": 1800,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "18"},
                                "UnitPrice": 75,
                                "Qty": 24,
                                "TaxCodeRef": {"value": "6"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_inserted == 1
    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.week_start == date(2028, 12, 29)
    assert line.week_end == date(2029, 1, 4)


def test_purchase_order_sync_service_parses_production_single_week_end_date() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="21",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="MN Enterprises Inc",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        display_name="Michael Manner",
        qb_item_id="21",
        qb_realm_id="realm-123",
        qb_environment="production",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "Id": "1434",
                    "DocNumber": "1352",
                    "TxnDate": "2026-03-08",
                    "CurrencyRef": {"value": "CAD"},
                    "POStatus": "Open",
                    "PrivateNote": "Michael Manner - Cost of consulting - 08/03/2026",
                    "VendorRef": {"value": "21", "name": vendor.vendor_name},
                    "TotalAmt": 4520,
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": (
                                "Michael Manner - Cost of consulting - 08/03/2026"
                            ),
                            "Amount": 4000,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {"value": "21", "name": worker.display_name},
                                "UnitPrice": 100,
                                "Qty": 40,
                                "TaxCodeRef": {"value": "6"},
                            },
                        }
                    ],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_inserted == 1
    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.worker_id == worker.worker_id
    assert line.week_start == date(2026, 3, 2)
    assert line.week_end == date(2026, 3, 8)


def test_purchase_order_sync_service_maps_production_fields() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="9",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Abdul Rahman Raafat Zaki Metwaly",
        status=VendorStatus.ACTIVE,
    )
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        display_name="Metwaly, Abdul Rahman Raafat Zaki",
        qb_item_id="1010000031",
        qb_realm_id="realm-123",
        qb_environment="production",
    )
    session.add(vendor)
    session.add(worker)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "VendorAddr": {
                        "Id": "1317",
                        "Line1": "Mr Abdul Rahman Raafat Zaki Metwaly",
                        "Line2": "16846181 Canada Inc.",
                        "Line3": "1055 Springwater Crescent",
                        "Line4": "Mississauga ON  L5V1G4",
                    },
                    "ShipAddr": {
                        "Id": "1318",
                        "Line1": "Axiom Global Technologies Canada Inc.",
                        "Line2": "210-2030 Bristol Circle",
                        "Line3": "Oakville ON  L6H 0H2",
                    },
                    "POEmail": {"Address": "abdul.metwaly@gmail.com"},
                    "EmailStatus": "NotSet",
                    "POStatus": "Closed",
                    "Id": "1356",
                    "SyncToken": "1",
                    "DocNumber": "1326",
                    "TxnDate": "2026-04-12",
                    "CurrencyRef": {"value": "CAD", "name": "Canadian Dollar"},
                    "PrivateNote": (
                        "Metwaly, Abdul Rahman Raafat Zaki - Consulting Services - "
                        "04/06-04/12/2026"
                    ),
                    "Line": [
                        {
                            "Id": "1",
                            "LineNum": 1,
                            "Description": (
                                "Metwaly, Abdul Rahman Raafat Zaki - Consulting Services - "
                                "04/06-04/12/2026"
                            ),
                            "Amount": 1600,
                            "DetailType": "ItemBasedExpenseLineDetail",
                            "ItemBasedExpenseLineDetail": {
                                "ItemRef": {
                                    "value": "1010000031",
                                    "name": "Metwaly, Abdul Rahman Raafat Zaki",
                                },
                                "UnitPrice": 40,
                                "Qty": 40,
                                "TaxCodeRef": {"value": "6"},
                            },
                        }
                    ],
                    "TxnTaxDetail": {
                        "TotalTax": 208,
                        "TaxLine": [
                            {
                                "Amount": 208,
                                "DetailType": "TaxLineDetail",
                                "TaxLineDetail": {
                                    "TaxPercent": 13,
                                    "NetAmountTaxable": 1600,
                                },
                            }
                        ],
                    },
                    "VendorRef": {
                        "value": "9",
                        "name": "Abdul Rahman Raafat Zaki Metwaly",
                    },
                    "APAccountRef": {
                        "value": "63",
                        "name": "Accounts Payable (A/P)",
                    },
                    "TotalAmt": 1808,
                    "GlobalTaxCalculation": "TaxExcluded",
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    po = session.store[QuickbooksPurchaseOrder][0]
    assert po.qb_environment == "production"
    assert po.qb_realm_id == "realm-123"
    assert po.po_number == "1326"
    assert po.currency_code == "CAD"
    assert po.qb_total_amount == Decimal("1808")
    assert po.qb_total_tax == Decimal("208")
    assert po.qb_global_tax_calculation == "TaxExcluded"
    assert po.qb_email_status == "NotSet"
    assert po.qb_po_email == "abdul.metwaly@gmail.com"
    assert po.qb_ap_account_ref == "63"
    assert po.qb_ap_account_name == "Accounts Payable (A/P)"
    assert po.qb_vendor_addr_json is not None
    assert "Mississauga ON" in po.qb_vendor_addr_json
    assert po.qb_ship_addr_json is not None
    assert "Oakville ON" in po.qb_ship_addr_json
    assert po.qb_tax_detail_json is not None
    assert '"TotalTax": 208' in po.qb_tax_detail_json

    line = session.store[QuickbooksPurchaseOrderLine][0]
    assert line.qb_environment == "production"
    assert line.qb_realm_id == "realm-123"
    assert line.worker_id == worker.worker_id
    assert line.week_start == date(2026, 4, 6)
    assert line.week_end == date(2026, 4, 12)
    assert line.qb_item_ref == "1010000031"
    assert line.qb_tax_code_ref == "6"


def test_purchase_order_sync_service_does_not_match_po_number_across_environments() -> None:
    session = FakeSession()
    sandbox_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="9",
        qb_realm_id="realm-123",
        qb_environment="sandbox",
        vendor_name="Sandbox Vendor",
        status=VendorStatus.ACTIVE,
    )
    production_vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="9",
        qb_realm_id="realm-123",
        qb_environment="production",
        vendor_name="Production Vendor",
        status=VendorStatus.ACTIVE,
    )
    sandbox_po = QuickbooksPurchaseOrder(
        qb_po_id="272",
        vendor_id=sandbox_vendor.vendor_id,
        po_number="1326",
        currency_code="USD",
        status=PurchaseOrderStatus.OPEN,
        qb_environment="sandbox",
        qb_realm_id="realm-123",
        qb_object_id="272",
    )
    session.add(sandbox_vendor)
    session.add(production_vendor)
    session.add(sandbox_po)
    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        environment="production",
        purchase_order_batches=[
            [
                {
                    "Id": "272",
                    "DocNumber": "1326",
                    "TxnDate": "2026-04-12",
                    "CurrencyRef": {"value": "CAD"},
                    "POStatus": "Closed",
                    "VendorRef": {"value": "9", "name": "Production Vendor"},
                    "TotalAmt": 1808,
                    "Line": [],
                }
            ]
        ],
    )
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    service = QuickbooksPurchaseOrderSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )

    result = service.sync_purchase_orders()

    assert result.records_inserted == 1
    assert len(session.store[QuickbooksPurchaseOrder]) == 2
    assert sandbox_po.qb_po_id == "272"
    production_po = next(
        po
        for po in session.store[QuickbooksPurchaseOrder]
        if po.qb_environment == "production"
    )
    assert production_po.qb_po_id == "production|realm-123|272"
    assert production_po.qb_object_id == "272"
    assert production_po.vendor_id == production_vendor.vendor_id


def test_purchase_order_sync_endpoint_returns_manual_sync_result(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_purchase_order_sync_service] = (
        lambda: StubPurchaseOrderSyncService()
    )

    response = client.post("/api/v1/integrations/qb/sync/purchase-orders")

    assert response.status_code == 200
    payload = response.json()
    assert payload["entity_name"] == "PurchaseOrder"
    assert payload["status"] == "SUCCESS"
    assert payload["records_inserted"] == 1


def test_create_raw_purchase_order_endpoint_returns_quickbooks_payload(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        raw_purchase_order_response={"PurchaseOrder": {"Id": "259", "DocNumber": "1007"}},
    )
    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_client] = lambda: quickbooks_client

    response = client.post(
        "/api/v1/integrations/qb/purchase-orders/raw",
        json={"payload": {"VendorRef": {"value": "41"}, "Line": []}},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["realm_id"] == "realm-123"
    assert payload["data"]["PurchaseOrder"]["Id"] == "259"
    assert quickbooks_client.requests[0]["method"] == "POST"
    assert quickbooks_client.requests[0]["company_path"] == "/purchaseorder"


def test_get_raw_purchase_order_endpoint_returns_quickbooks_payload(
    client: TestClient,
) -> None:
    from app.api.dependencies import require_super_admin

    class DummyInternalUser:
        def __init__(self) -> None:
            self.internal_user_id = uuid4()
            self.role = InternalUserRole.SUPER_ADMIN

    quickbooks_client = StubQuickbooksClient(
        vendor_batches=[],
        raw_purchase_order_response={"PurchaseOrder": {"Id": "259", "DocNumber": "1007"}},
    )
    app.dependency_overrides[require_super_admin] = lambda: DummyInternalUser()
    app.dependency_overrides[get_quickbooks_client] = lambda: quickbooks_client

    response = client.get("/api/v1/integrations/qb/purchase-orders/259/raw")

    assert response.status_code == 200
    payload = response.json()
    assert payload["data"]["PurchaseOrder"]["DocNumber"] == "1007"
    assert quickbooks_client.requests[0]["method"] == "GET"
    assert quickbooks_client.requests[0]["company_path"] == "/purchaseorder/259"

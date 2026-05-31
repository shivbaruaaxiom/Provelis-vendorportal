from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from app.models.enums import QuickbooksSyncStatus
from app.models.quickbooks_bill_payment import QuickbooksBillPayment
from app.models.quickbooks_bill_payment_link import QuickbooksBillPaymentLink
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.services.quickbooks_bill_payment_sync import QuickbooksBillPaymentSyncService
from app.services.quickbooks_sync import QuickbooksSyncRunner


class DummyConnection:
    def __init__(self, realm_id: str = "realm-123", environment: str = "sandbox") -> None:
        self.realm_id = realm_id
        self.environment = environment


class StubQuickbooksClient:
    def __init__(
        self,
        *,
        bill_payment_batches: list[list[dict[str, object]]],
        environment: str = "sandbox",
    ) -> None:
        self._connection = DummyConnection(environment=environment)
        self._bill_payment_batches = bill_payment_batches
        self.requests: list[dict[str, object]] = []

    def get_active_connection(self) -> DummyConnection:
        return self._connection

    def request_company_json(self, **kwargs):
        self.requests.append(kwargs)
        query = kwargs.get("query", {}).get("query", "")
        if kwargs.get("company_path") == "/query" and "BillPayment" in str(query):
            batch_index = len(
                [
                    request
                    for request in self.requests
                    if request.get("company_path") == "/query"
                    and "BillPayment" in str(request.get("query", {}).get("query", ""))
                ]
            ) - 1
            batch = (
                self._bill_payment_batches[batch_index]
                if batch_index < len(self._bill_payment_batches)
                else []
            )
            return {"QueryResponse": {"BillPayment": batch}}
        return {"QueryResponse": {}}


class FakeQuery:
    def __init__(self, session: FakeSession, model) -> None:
        self._session = session
        self._model = model
        self._criteria = []

    def filter(self, *criteria) -> FakeQuery:
        self._criteria.extend(criteria)
        return self

    def first(self):
        for item in self.all():
            return item
        return None

    def all(self):
        return [
            item
            for item in self._session.store.get(self._model, [])
            if self._matches(item)
        ]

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
            QuickbooksBillPayment: [],
            QuickbooksBillPaymentLink: [],
            QuickbooksSyncRun: [],
            QuickbooksSyncState: [],
            Vendor: [],
        }
        self.commits = 0
        self.rollbacks = 0

    def query(self, model):
        return FakeQuery(self, model)

    def add(self, instance) -> None:
        bucket = self.store[type(instance)]
        if instance not in bucket:
            bucket.append(instance)

    def commit(self) -> None:
        self.commits += 1

    def rollback(self) -> None:
        self.rollbacks += 1


def _service(
    *,
    session: FakeSession,
    quickbooks_client: StubQuickbooksClient,
) -> QuickbooksBillPaymentSyncService:
    return QuickbooksBillPaymentSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=QuickbooksSyncRunner(
            db=session,
            quickbooks_client=quickbooks_client,
        ),
    )


def test_bill_payment_sync_service_inserts_payment_and_links() -> None:
    session = FakeSession()
    vendor = Vendor(
        vendor_id=uuid4(),
        qb_vendor_id="59",
        vendor_name="TechSource Staffing",
    )
    session.add(vendor)
    quickbooks_client = StubQuickbooksClient(
        bill_payment_batches=[
            [
                {
                    "Id": "900",
                    "VendorRef": {"value": "59"},
                    "TxnDate": "2026-05-01",
                    "TotalAmt": 1250,
                    "CurrencyRef": {"value": "CAD"},
                    "PayType": "Check",
                    "SyncToken": "0",
                    "MetaData": {
                        "CreateTime": "2026-05-01T10:00:00+00:00",
                        "LastUpdatedTime": "2026-05-01T10:05:00+00:00",
                    },
                    "Line": [
                        {
                            "Amount": 1250,
                            "LinkedTxn": [
                                {
                                    "TxnId": "800",
                                    "TxnType": "Bill",
                                    "TxnLineId": "1",
                                }
                            ],
                        }
                    ],
                }
            ]
        ]
    )

    result = _service(
        session=session,
        quickbooks_client=quickbooks_client,
    ).sync_bill_payments()

    assert result.records_fetched == 1
    assert result.records_inserted == 1
    assert len(session.store[QuickbooksBillPayment]) == 1
    payment = session.store[QuickbooksBillPayment][0]
    assert payment.qb_bill_payment_id == "900"
    assert payment.vendor_id == vendor.vendor_id
    assert payment.currency_code == "CAD"
    assert len(session.store[QuickbooksBillPaymentLink]) == 1
    link = session.store[QuickbooksBillPaymentLink][0]
    assert link.qb_bill_payment_id == "900"
    assert link.qb_bill_id == "800"
    assert link.linked_txn_type == "Bill"


def test_bill_payment_sync_service_uses_incremental_query_after_successful_sync() -> None:
    session = FakeSession()
    session.add(
        QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id="realm-123",
            entity_name="BillPayment",
            qb_environment="production",
            last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
            last_status=QuickbooksSyncStatus.SUCCESS,
        )
    )
    quickbooks_client = StubQuickbooksClient(
        bill_payment_batches=[[]],
        environment="production",
    )

    result = _service(
        session=session,
        quickbooks_client=quickbooks_client,
    ).sync_bill_payments()

    assert result.records_fetched == 0
    bill_payment_query = quickbooks_client.requests[0]["query"]["query"]
    assert "WHERE MetaData.LastUpdatedTime >=" in bill_payment_query
    assert "2026-05-14T11:50:00Z" in bill_payment_query


def test_bill_payment_sync_service_can_force_full_query_after_successful_sync() -> None:
    session = FakeSession()
    session.add(
        QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id="realm-123",
            entity_name="BillPayment",
            qb_environment="production",
            last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
            last_status=QuickbooksSyncStatus.SUCCESS,
        )
    )
    quickbooks_client = StubQuickbooksClient(
        bill_payment_batches=[[]],
        environment="production",
    )

    result = _service(
        session=session,
        quickbooks_client=quickbooks_client,
    ).sync_bill_payments(full_sync=True)

    assert result.records_fetched == 0
    bill_payment_query = quickbooks_client.requests[0]["query"]["query"]
    assert "WHERE MetaData.LastUpdatedTime" not in bill_payment_query

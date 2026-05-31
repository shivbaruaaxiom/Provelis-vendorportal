from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

import pytest

from app.models.enums import QuickbooksSyncStatus, VendorStatus
from app.models.quickbooks_bill import QuickbooksBill
from app.models.quickbooks_bill_line import QuickbooksBillLine
from app.models.quickbooks_purchase_order_line import QuickbooksPurchaseOrderLine
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.vendor import Vendor
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_invoice_line import VendorInvoiceLine
from app.models.worker import Worker
from app.services.quickbooks_bill_sync import QuickbooksBillSyncService
from app.services.quickbooks_sync import QuickbooksSyncRunner


class DummyConnection:
    def __init__(self, realm_id: str = "realm-123", environment: str = "sandbox") -> None:
        self.realm_id = realm_id
        self.environment = environment


class StubQuickbooksClient:
    def __init__(
        self,
        bill_batches: list[list[dict[str, object]]],
        environment: str = "sandbox",
    ) -> None:
        self._connection = DummyConnection(environment=environment)
        self._bill_batches = bill_batches
        self._query_calls = 0
        self.requests: list[dict[str, object]] = []

    def get_active_connection(self) -> DummyConnection:
        return self._connection

    def request_company_json(self, **kwargs):
        self.requests.append(kwargs)
        batch_index = self._query_calls
        self._query_calls += 1
        bills = (
            self._bill_batches[batch_index]
            if batch_index < len(self._bill_batches)
            else []
        )
        return {"QueryResponse": {"Bill": bills}}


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

        if self._model is QuickbooksBill:
            qb_bill_id = self._extract_value("qb_bill_id")
            for item in store:
                if item.qb_bill_id == qb_bill_id:
                    return item
            return None

        if self._model is QuickbooksSyncState:
            realm_id = self._extract_value("realm_id")
            entity_name = self._extract_value("entity_name")
            for item in store:
                if item.realm_id == realm_id and item.entity_name == entity_name:
                    return item
            return None

        return store[0] if store else None

    def all(self):
        store = self._session.store[self._model]
        return list(store)

    def delete(self, synchronize_session=None):
        del synchronize_session
        if self._model is QuickbooksBillLine:
            qb_bill_id = self._extract_value("qb_bill_id")
            doomed = [
                line
                for line in list(self._session.store[QuickbooksBillLine])
                if qb_bill_id is None or line.qb_bill_id == qb_bill_id
            ]
            for line in doomed:
                self._session.store[QuickbooksBillLine].remove(line)
            return len(doomed)

        if self._model is not QuickbooksBill:
            return 0
        qb_bill_ids: set[str] = set()
        for criterion in self._criteria:
            if getattr(criterion.left, "key", None) != "qb_bill_id":
                continue
            raw_value = criterion.right.value
            if isinstance(raw_value, (list, tuple, set)):
                qb_bill_ids.update(str(value) for value in raw_value)
            elif raw_value is not None:
                qb_bill_ids.add(str(raw_value))
        doomed = [
            bill for bill in list(self._session.store[QuickbooksBill]) if bill.qb_bill_id in qb_bill_ids
        ]
        for bill in doomed:
            self._session.store[QuickbooksBill].remove(bill)
        return len(doomed)

    def _extract_value(self, field_name: str):
        for criterion in self._criteria:
            if getattr(criterion.left, "key", None) == field_name:
                return criterion.right.value
        return None


class FakeSession:
    def __init__(self) -> None:
        self.store = {
            Vendor: [],
            QuickbooksBill: [],
            QuickbooksBillLine: [],
            QuickbooksPurchaseOrderLine: [],
            VendorInvoice: [],
            VendorInvoiceLine: [],
            Worker: [],
            QuickbooksSyncState: [],
            QuickbooksSyncRun: [],
        }
        self.commits = 0
        self.rollbacks = 0

    def query(self, model):
        return FakeQuery(self, model)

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

    def rollback(self) -> None:
        self.rollbacks += 1


def _vendor(*, qb_vendor_id: str) -> Vendor:
    return Vendor(
        vendor_id=uuid4(),
        qb_vendor_id=qb_vendor_id,
        vendor_name=f"Vendor-{qb_vendor_id}",
        status=VendorStatus.ACTIVE,
    )


def _bill_payload(*, bill_id: str, qb_vendor_id: str | None) -> dict[str, object]:
    payload: dict[str, object] = {
        "Id": bill_id,
        "DocNumber": f"DOC-{bill_id}",
        "TxnDate": "2026-03-01",
        "TotalAmt": 100,
        "Balance": 100,
        "MetaData": {
            "CreateTime": "2026-03-01T10:00:00+00:00",
            "LastUpdatedTime": "2026-03-01T10:00:00+00:00",
        },
    }
    if qb_vendor_id is not None:
        payload["VendorRef"] = {"value": qb_vendor_id}
    return payload


def _build_service(
    *,
    session: FakeSession,
    bill_batches: list[list[dict[str, object]]],
) -> QuickbooksBillSyncService:
    quickbooks_client = StubQuickbooksClient(bill_batches=bill_batches)
    sync_runner = QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client)
    return QuickbooksBillSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=sync_runner,
    )


def test_bill_sync_maps_vendor_ref_to_internal_vendor_id() -> None:
    session = FakeSession()
    vendor = _vendor(qb_vendor_id="46")
    session.add(vendor)
    service = _build_service(
        session=session,
        bill_batches=[[_bill_payload(bill_id="BILL-001", qb_vendor_id="46")]],
    )

    result = service.sync_bills()

    assert result.status == QuickbooksSyncStatus.SUCCESS
    assert result.records_inserted == 1
    assert len(session.store[QuickbooksBill]) == 1
    persisted_bill = session.store[QuickbooksBill][0]
    assert persisted_bill.qb_bill_id == "sandbox|realm-123|BILL-001"
    assert persisted_bill.qb_object_id == "BILL-001"
    assert persisted_bill.qb_environment == "sandbox"
    assert persisted_bill.qb_realm_id == "realm-123"
    assert persisted_bill.vendor_id == vendor.vendor_id


def test_bill_sync_uses_incremental_query_after_successful_sync() -> None:
    session = FakeSession()
    session.add(
        QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id="realm-123",
            entity_name="Bill",
            qb_environment="production",
            last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
            last_status=QuickbooksSyncStatus.SUCCESS,
        )
    )
    quickbooks_client = StubQuickbooksClient(
        bill_batches=[[]],
        environment="production",
    )
    service = QuickbooksBillSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client),
    )

    result = service.sync_bills()

    assert result.records_fetched == 0
    bill_query = quickbooks_client.requests[0]["query"]["query"]
    assert "WHERE MetaData.LastUpdatedTime >=" in bill_query
    assert "2026-05-14T11:50:00Z" in bill_query


def test_bill_sync_can_force_full_query_after_successful_sync() -> None:
    session = FakeSession()
    session.add(
        QuickbooksSyncState(
            sync_state_id=uuid4(),
            realm_id="realm-123",
            entity_name="Bill",
            qb_environment="production",
            last_successful_sync_at=datetime(2026, 5, 14, 12, 0, tzinfo=UTC),
            last_status=QuickbooksSyncStatus.SUCCESS,
        )
    )
    quickbooks_client = StubQuickbooksClient(
        bill_batches=[[]],
        environment="production",
    )
    service = QuickbooksBillSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client),
    )

    result = service.sync_bills(full_sync=True)

    assert result.records_fetched == 0
    bill_query = quickbooks_client.requests[0]["query"]["query"]
    assert "WHERE MetaData.LastUpdatedTime" not in bill_query


def test_bill_sync_rejects_missing_vendor_ref() -> None:
    session = FakeSession()
    service = _build_service(
        session=session,
        bill_batches=[[{"Id": "BILL-002", "DocNumber": "DOC-BILL-002"}]],
    )

    with pytest.raises(ValueError, match="missing VendorRef"):
        service.sync_bills()

    assert len(session.store[QuickbooksBill]) == 0


def test_bill_sync_rejects_missing_vendor_ref_value() -> None:
    session = FakeSession()
    service = _build_service(
        session=session,
        bill_batches=[
            [
                {
                    "Id": "BILL-003",
                    "DocNumber": "DOC-BILL-003",
                    "VendorRef": {"name": "Vendor without ID"},
                }
            ]
        ],
    )

    with pytest.raises(ValueError, match="VendorRef.value is missing"):
        service.sync_bills()

    assert len(session.store[QuickbooksBill]) == 0


def test_bill_sync_rejects_unmapped_vendor_ref_value() -> None:
    session = FakeSession()
    service = _build_service(
        session=session,
        bill_batches=[[_bill_payload(bill_id="BILL-004", qb_vendor_id="9999")]],
    )

    with pytest.raises(ValueError, match="No local vendor found"):
        service.sync_bills()

    assert len(session.store[QuickbooksBill]) == 0


def test_bill_sync_multi_bill_run_persists_valid_and_rejects_unmapped() -> None:
    session = FakeSession()
    valid_vendor = _vendor(qb_vendor_id="46")
    session.add(valid_vendor)
    service = _build_service(
        session=session,
        bill_batches=[
            [
                _bill_payload(bill_id="BILL-VALID", qb_vendor_id="46"),
                _bill_payload(bill_id="BILL-INVALID", qb_vendor_id="404"),
            ]
        ],
    )

    with pytest.raises(ValueError, match="No local vendor found"):
        service.sync_bills()

    assert [bill.qb_bill_id for bill in session.store[QuickbooksBill]] == [
        "sandbox|realm-123|BILL-VALID"
    ]
    assert session.rollbacks == 1
    assert len(session.store[QuickbooksSyncRun]) >= 1
    assert session.store[QuickbooksSyncRun][-1].status == QuickbooksSyncStatus.FAILED
    assert session.store[QuickbooksSyncRun][-1].finished_at is not None
    assert session.store[QuickbooksSyncRun][-1].error is not None
    assert session.store[QuickbooksSyncState][-1].last_status == QuickbooksSyncStatus.FAILED


def test_bill_sync_keeps_local_bills_missing_from_quickbooks() -> None:
    session = FakeSession()
    vendor = _vendor(qb_vendor_id="46")
    session.add(vendor)
    session.add(
        QuickbooksBill(
            qb_bill_id="BILL-STALE",
            vendor_id=vendor.vendor_id,
            qb_vendor_ref="46",
            doc_number="DOC-BILL-STALE",
            currency_code="USD",
        )
    )
    session.add(
        QuickbooksBill(
            qb_bill_id="BILL-KEEP",
            vendor_id=vendor.vendor_id,
            qb_vendor_ref="46",
            doc_number="DOC-BILL-KEEP",
            currency_code="USD",
        )
    )
    service = _build_service(
        session=session,
        bill_batches=[[_bill_payload(bill_id="BILL-KEEP", qb_vendor_id="46")]],
    )

    result = service.sync_bills()

    assert result.status == QuickbooksSyncStatus.SUCCESS
    assert result.records_deleted == 0
    assert [bill.qb_bill_id for bill in session.store[QuickbooksBill]] == [
        "BILL-STALE",
        "sandbox|realm-123|BILL-KEEP",
    ]


def test_bill_sync_rekeys_legacy_bill_with_existing_lines() -> None:
    session = FakeSession()
    vendor = _vendor(qb_vendor_id="46")
    session.add(vendor)
    session.add(
        QuickbooksBill(
            qb_bill_id="1435",
            qb_object_id="1435",
            qb_environment="production",
            qb_realm_id="realm-123",
            vendor_id=vendor.vendor_id,
            qb_vendor_ref="46",
            doc_number="DOC-1435",
            currency_code="CAD",
        )
    )
    session.add(
        QuickbooksBillLine(
            qb_bill_line_id="1435:1",
            qb_bill_id="1435",
            vendor_id=vendor.vendor_id,
            qb_line_num=1,
            qb_line_object_id="1",
        )
    )
    raw_bill = {
        **_bill_payload(bill_id="1435", qb_vendor_id="46"),
        "Line": [
            {
                "Id": "1",
                "LineNum": 1,
                "Description": "Michael Manner - Cost of consulting - 15/02/2026",
                "Amount": 4000,
                "DetailType": "ItemBasedExpenseLineDetail",
                "ItemBasedExpenseLineDetail": {
                    "ItemRef": {"value": "21", "name": "Michael Manner"},
                    "UnitPrice": 100,
                    "Qty": 40,
                    "TaxCodeRef": {"value": "6"},
                },
            }
        ],
    }
    quickbooks_client = StubQuickbooksClient(
        bill_batches=[[raw_bill]],
        environment="production",
    )
    service = QuickbooksBillSyncService(
        db=session,
        quickbooks_client=quickbooks_client,
        sync_runner=QuickbooksSyncRunner(db=session, quickbooks_client=quickbooks_client),
    )

    result = service.sync_bills()

    assert result.records_updated == 2
    bill = session.store[QuickbooksBill][0]
    assert bill.qb_bill_id == "production|realm-123|1435"
    assert bill.qb_object_id == "1435"
    assert [line.qb_bill_line_id for line in session.store[QuickbooksBillLine]] == [
        "production|realm-123|1435:1"
    ]
    assert session.store[QuickbooksBillLine][0].qb_bill_id == bill.qb_bill_id


def test_bill_sync_persists_header_detail_fields_and_linked_po_lines() -> None:
    session = FakeSession()
    vendor = _vendor(qb_vendor_id="46")
    worker = Worker(
        worker_id=uuid4(),
        vendor_id=vendor.vendor_id,
        display_name="Nair, Kavya",
        qb_item_id="36",
    )
    po_line = QuickbooksPurchaseOrderLine(
        qb_po_line_id="sandbox|realm-123|261:1",
        qb_po_id="sandbox|realm-123|261",
        vendor_id=vendor.vendor_id,
        worker_id=worker.worker_id,
        candidate_name_snapshot="Nair, Kavya",
        qb_line_object_id="1",
        qb_environment="sandbox",
        qb_realm_id="realm-123",
    )
    session.add(vendor)
    session.add(worker)
    session.add(po_line)
    raw_bill = {
        "Id": "284",
        "DocNumber": "NK3",
        "TxnDate": "2026-04-20",
        "DueDate": "2026-05-20",
        "TotalAmt": 5440,
        "Balance": 5440,
        "VendorRef": {"value": "46", "name": vendor.vendor_name},
        "APAccountRef": {"value": "33", "name": "Accounts Payable (A/P)"},
        "VendorAddr": {"Line1": "42 Main St.", "City": "Middlefield"},
        "TxnTaxDetail": {"TotalTax": 0},
        "Line": [
            {
                "Id": "1",
                "LineNum": 1,
                "Description": "Nair, Kavya | WEEK: 2026-03-02 to 2026-03-08",
                "Amount": 5440,
                "LinkedTxn": [
                    {
                        "TxnId": "261",
                        "TxnType": "PurchaseOrder",
                        "TxnLineId": "1",
                    }
                ],
                "DetailType": "ItemBasedExpenseLineDetail",
                "ItemBasedExpenseLineDetail": {
                    "BillableStatus": "NotBillable",
                    "ItemRef": {"value": "36", "name": "Nair, Kavya"},
                    "UnitPrice": 68,
                    "Qty": 80,
                    "TaxCodeRef": {"value": "NON"},
                },
            }
        ],
    }
    service = _build_service(session=session, bill_batches=[[raw_bill]])

    result = service.sync_bills()

    assert result.records_inserted == 1
    bill = session.store[QuickbooksBill][0]
    assert bill.qb_bill_id == "sandbox|realm-123|284"
    assert bill.qb_object_id == "284"
    assert bill.qb_ap_account_ref == "33"
    assert bill.qb_vendor_addr_json == {"Line1": "42 Main St.", "City": "Middlefield"}
    assert bill.qb_total_tax == Decimal("0")

    line = session.store[QuickbooksBillLine][0]
    assert line.qb_bill_line_id == "sandbox|realm-123|284:1"
    assert line.qb_po_line_id == "sandbox|realm-123|261:1"
    assert line.worker_id == worker.worker_id
    assert line.hours_billed == Decimal("80")
    assert line.pay_rate == Decimal("68")
    assert line.qb_linked_txn_id == "261"
    assert line.qb_linked_txn_line_id == "1"
    assert line.qb_billable_status == "NotBillable"

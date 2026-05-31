from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.api.dependencies import (
    get_current_internal_user,
    get_quickbooks_bill_workflow_service,
    get_vendor_invoice_service,
)
from app.main import app
from app.models.enums import AttachmentType, InternalUserRole, MatchStatus, VendorInvoiceStatus
from app.models.vendor_invoice_file import VendorInvoiceFile
from app.services.quickbooks_bill_workflow import (
    QuickbooksBillWorkflowError,
    QuickbooksBillWorkflowService,
)


class DummyBillWorkflowService:
    def create_bill_for_validated_invoice(self, *, invoice_id):
        return SimpleNamespace(
            invoice_id=invoice_id,
            qb_bill_id="149",
            status="QB_CREATED",
            realm_id="9341456620414232",
            data={"Bill": {"Id": "149"}},
        )


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


class FakeQuery:
    def __init__(self, invoice) -> None:
        self._invoice = invoice

    def options(self, *_args, **_kwargs):
        return self

    def filter(self, *_args, **_kwargs):
        return self

    def first(self):
        return self._invoice


class CommitFailureSession:
    def __init__(self, invoice, *, fail_commit: bool = True) -> None:
        self.invoice = invoice
        self.fail_commit = fail_commit
        self.rollback_called = False
        self.commit_called = False
        self.added = []

    def query(self, _model):
        return FakeQuery(self.invoice)

    def add(self, instance) -> None:
        self.added.append(instance)

    def get(self, *_args, **_kwargs):
        return None

    def flush(self) -> None:
        return None

    def commit(self) -> None:
        self.commit_called = True
        if self.fail_commit:
            raise SQLAlchemyError("commit failed")

    def rollback(self) -> None:
        self.rollback_called = True


class RecordingQuickbooksClient:
    def __init__(self) -> None:
        self.calls = []
        self.existing_query_result = []

    def get_active_connection(self):
        return SimpleNamespace(realm_id="9341456620414232")

    def request_company_json(self, **kwargs):
        self.calls.append(kwargs)
        if kwargs.get("company_path") == "/query":
            return {"QueryResponse": {"Bill": self.existing_query_result}}
        return {
            "Bill": {
                "Id": "149",
                "SyncToken": "1",
                "DocNumber": "ABC101",
                "VendorRef": {"value": "56"},
                "TxnDate": "2026-04-08",
                "Line": [
                    {
                        "Id": "1",
                        "LineNum": 1,
                        "Amount": 400,
                        "Description": "test",
                        "DetailType": "ItemBasedExpenseLineDetail",
                        "ItemBasedExpenseLineDetail": {
                            "ItemRef": {"value": "101"},
                            "TaxCodeRef": {"value": "NON"},
                        },
                    }
                ],
            }
        }


def test_build_qbo_payload_uses_item_based_lines() -> None:
    workflow_service = QuickbooksBillWorkflowService(
        db=SimpleNamespace(),
        quickbooks_client=SimpleNamespace(),
    )
    vendor = SimpleNamespace(qb_vendor_id="56")
    worker = SimpleNamespace(qb_item_id="101", qb_tax_code_ref="NON")
    po_line = SimpleNamespace(
        qb_item_ref="101",
        qb_tax_code_ref="NON",
        qb_po_id="DA-PO-301",
        qb_po_line_id="DA-PO-301:1",
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        candidate_name_snapshot="Dummy, Alpha",
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        line_amount=Decimal("400.00"),
        qb_po_line_id="DA-PO-301:1",
        po_line=po_line,
        worker=worker,
        match_status=MatchStatus.MATCHED,
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor=vendor,
        vendor_invoice_number="ABC101",
        invoice_date=date(2026, 4, 1),
        submitted_at=datetime(2026, 4, 8, 15, 30, tzinfo=UTC),
        currency_code="USD",
    )

    payload = workflow_service._build_qbo_payload(invoice=invoice, billable_lines=[line])

    assert payload["VendorRef"] == {"value": "56"}
    assert payload["DocNumber"] == "ABC101"
    assert payload["TxnDate"] == "2026-04-08"
    assert payload["CurrencyRef"] == {"value": "USD"}
    assert payload["GlobalTaxCalculation"] == "TaxExcluded"
    assert payload["LinkedTxn"] == [
        {
            "TxnId": "DA-PO-301",
            "TxnType": "PurchaseOrder",
        }
    ]
    assert len(payload["Line"]) == 1
    line_payload = payload["Line"][0]
    assert line_payload["DetailType"] == "ItemBasedExpenseLineDetail"
    assert line_payload["Amount"] == 400.0
    assert line_payload["LinkedTxn"] == [
        {
            "TxnId": "DA-PO-301",
            "TxnType": "PurchaseOrder",
            "TxnLineId": "1",
        }
    ]
    assert "PO LINE: DA-PO-301:1" in line_payload["Description"]
    assert line_payload["ItemBasedExpenseLineDetail"]["ItemRef"] == {"value": "101"}
    assert line_payload["ItemBasedExpenseLineDetail"]["Qty"] == 8.0
    assert line_payload["ItemBasedExpenseLineDetail"]["UnitPrice"] == 50.0


def test_normalize_bill_preserves_production_tax_term_and_address_fields() -> None:
    workflow_service = QuickbooksBillWorkflowService(
        db=SimpleNamespace(),
        quickbooks_client=SimpleNamespace(),
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor_id=uuid4(),
    )
    raw_bill = {
        "Id": "1404",
        "SyncToken": "1",
        "DocNumber": "AMIINV007",
        "TxnDate": "2026-04-23",
        "DueDate": "2026-05-08",
        "CurrencyRef": {"value": "CAD", "name": "Canadian Dollar"},
        "VendorRef": {"value": "9", "name": "Abdul Rahman Raafat Zaki Metwaly"},
        "APAccountRef": {"value": "63", "name": "Accounts Payable (A/P)"},
        "SalesTermRef": {"value": "2"},
        "Balance": 0,
        "TotalAmt": 4068,
        "GlobalTaxCalculation": "TaxExcluded",
        "VendorAddr": {
            "Id": "1374",
            "Line1": "Mr Abdul Rahman Raafat Zaki Metwaly",
            "Line2": "16846181 Canada Inc.",
            "Line3": "1055 Springwater Crescent",
            "Line4": "Mississauga ON  L5V1G4",
        },
        "TxnTaxDetail": {
            "TotalTax": 468,
            "TaxLine": [
                {
                    "Amount": 468,
                    "DetailType": "TaxLineDetail",
                    "TaxLineDetail": {
                        "TaxRateRef": {"value": "11"},
                        "PercentBased": True,
                        "TaxPercent": 13,
                        "NetAmountTaxable": 3600,
                    },
                }
            ],
        },
        "MetaData": {
            "CreateTime": "2026-05-07T11:20:25-07:00",
            "LastUpdatedTime": "2026-05-07T11:20:43-07:00",
        },
    }

    normalized = workflow_service._normalize_bill(
        raw_bill=raw_bill,
        invoice=invoice,
    )

    assert normalized["currency_code"] == "CAD"
    assert normalized["balance_amount"] == Decimal("0")
    assert normalized["qb_sales_term_ref"] == "2"
    assert normalized["qb_total_tax"] == Decimal("468")
    assert normalized["qb_global_tax_calculation"] == "TaxExcluded"
    assert normalized["qb_vendor_addr_json"] == raw_bill["VendorAddr"]
    assert normalized["qb_tax_detail_json"] == raw_bill["TxnTaxDetail"]
    assert normalized["raw_payload_json"] == raw_bill


def test_validate_billable_lines_rejects_po_mismatch_for_linked_bill() -> None:
    workflow_service = QuickbooksBillWorkflowService(
        db=SimpleNamespace(),
        quickbooks_client=SimpleNamespace(),
    )
    po_line = SimpleNamespace(
        qb_po_line_id="DA-PO-301:1",
        qb_item_ref="101",
        qb_tax_code_ref="NON",
        remaining_amount=Decimal("4960.00"),
        hours_authorized=Decimal("80.00"),
        pay_rate=Decimal("62.0000"),
        expected_amount=Decimal("4960.00"),
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("78.00"),
        pay_rate=Decimal("62.0000"),
        line_amount=Decimal("4836.00"),
        qb_po_line_id="DA-PO-301:1",
        po_line=po_line,
        worker=SimpleNamespace(qb_item_id="101", qb_tax_code_ref="NON"),
        match_status=MatchStatus.EXCEPTION_APPROVED,
    )

    with pytest.raises(QuickbooksBillWorkflowError) as exc_info:
        workflow_service._validate_billable_lines([line])

    assert "cannot be linked to QuickBooks PO line" in str(exc_info.value)


def test_create_bill_rejects_non_validated_invoice_status() -> None:
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        status=VendorInvoiceStatus.EXCEPTION,
        qb_bill_id=None,
        lines=[SimpleNamespace()],
        vendor=SimpleNamespace(qb_vendor_id="56", terms=[]),
    )
    db = CommitFailureSession(invoice)
    workflow_service = QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=SimpleNamespace(),
    )

    with pytest.raises(QuickbooksBillWorkflowError) as exc_info:
        workflow_service.create_bill_for_validated_invoice(invoice_id=invoice.invoice_id)

    assert str(exc_info.value) == "Only validated invoices can be sent to QuickBooks."


def test_create_bill_rolls_back_and_requires_sync_on_commit_failure(monkeypatch) -> None:
    vendor = SimpleNamespace(qb_vendor_id="56", terms=[])
    po_line = SimpleNamespace(
        qb_po_id="DA-PO-301",
        qb_po_line_id="DA-PO-301:1",
        qb_item_ref="101",
        qb_tax_code_ref="NON",
        remaining_amount=Decimal("400.00"),
        hours_authorized=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        expected_amount=Decimal("400.00"),
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        candidate_name_snapshot="Dummy, Alpha",
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        line_amount=Decimal("400.00"),
        qb_po_line_id="DA-PO-301:1",
        po_line=po_line,
        worker=SimpleNamespace(qb_item_id="101", qb_tax_code_ref="NON"),
        match_status=MatchStatus.MATCHED,
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor=vendor,
        vendor_id=uuid4(),
        vendor_invoice_number="ABC101",
        invoice_date=date(2026, 4, 1),
        submitted_at=datetime(2026, 4, 8, 15, 30, tzinfo=UTC),
        currency_code="USD",
        status=VendorInvoiceStatus.VALIDATED,
        qb_bill_id=None,
        lines=[line],
        files=[],
        approved_at=None,
    )
    db = CommitFailureSession(invoice)
    quickbooks_client = RecordingQuickbooksClient()
    workflow_service = QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=quickbooks_client,
    )

    monkeypatch.setattr(
        workflow_service,
        "_persist_bill_response",
        lambda **kwargs: SimpleNamespace(
            qb_bill_id="149",
            qb_created_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
            synced_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
        ),
    )
    monkeypatch.setattr(
        workflow_service,
        "_upload_bill_attachment_if_available",
        lambda **kwargs: None,
    )
    monkeypatch.setattr(
        workflow_service,
        "_apply_po_consumption",
        lambda **kwargs: [],
    )
    monkeypatch.setattr(
        workflow_service,
        "_push_po_updates_to_quickbooks",
        lambda **kwargs: [],
    )

    with pytest.raises(QuickbooksBillWorkflowError) as exc_info:
        workflow_service.create_bill_for_validated_invoice(invoice_id=invoice.invoice_id)

    assert "local persistence failed" in str(exc_info.value)
    assert "remains the source of truth" in str(exc_info.value)
    assert db.rollback_called is True
    assert len(quickbooks_client.calls) == 3
    assert quickbooks_client.calls[0]["company_path"] == "/query"
    assert quickbooks_client.calls[1]["company_path"] == "/query"
    assert quickbooks_client.calls[2]["company_path"] == "/bill"


def test_create_bill_commits_even_when_po_sync_failure_is_reported(monkeypatch) -> None:
    vendor = SimpleNamespace(qb_vendor_id="56", terms=[])
    po_line = SimpleNamespace(
        qb_po_id="DA-PO-301",
        qb_po_line_id="DA-PO-301:1",
        qb_item_ref="101",
        qb_tax_code_ref="NON",
        remaining_amount=Decimal("400.00"),
        hours_authorized=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        expected_amount=Decimal("400.00"),
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        candidate_name_snapshot="Dummy, Alpha",
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        line_amount=Decimal("400.00"),
        qb_po_line_id="DA-PO-301:1",
        po_line=po_line,
        worker=SimpleNamespace(qb_item_id="101", qb_tax_code_ref="NON"),
        match_status=MatchStatus.MATCHED,
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor=vendor,
        vendor_id=uuid4(),
        vendor_invoice_number="ABC101",
        invoice_date=date(2026, 4, 1),
        submitted_at=datetime(2026, 4, 8, 15, 30, tzinfo=UTC),
        currency_code="USD",
        status=VendorInvoiceStatus.VALIDATED,
        qb_bill_id=None,
        lines=[line],
        files=[],
        approved_at=None,
    )
    db = CommitFailureSession(invoice, fail_commit=False)
    quickbooks_client = RecordingQuickbooksClient()
    workflow_service = QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=quickbooks_client,
    )

    monkeypatch.setattr(
        workflow_service,
        "_persist_bill_response",
        lambda **kwargs: SimpleNamespace(
            qb_bill_id="149",
            qb_created_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
            synced_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
        ),
    )
    monkeypatch.setattr(workflow_service, "_upload_bill_attachment_if_available", lambda **kwargs: None)
    monkeypatch.setattr(workflow_service, "_apply_po_consumption", lambda **kwargs: [SimpleNamespace(qb_po_id="DA-PO-301")])
    monkeypatch.setattr(
        workflow_service,
        "_push_po_updates_to_quickbooks",
        lambda **kwargs: [{"qb_po_id": "DA-PO-301", "updated": False, "error": "sync failed"}],
    )

    result = workflow_service.create_bill_for_validated_invoice(invoice_id=invoice.invoice_id)

    assert result.qb_bill_id == "149"
    assert result.status == "QB_CREATED"
    assert db.rollback_called is False
    assert db.commit_called is True
    assert result.data["po_updates"][0]["updated"] is False


def test_create_bill_reuses_existing_quickbooks_bill_before_creating_new_one(monkeypatch) -> None:
    vendor = SimpleNamespace(qb_vendor_id="56", terms=[])
    po_line = SimpleNamespace(
        qb_po_id="DA-PO-301",
        qb_po_line_id="DA-PO-301:1",
        qb_item_ref="101",
        qb_tax_code_ref="NON",
        remaining_amount=Decimal("400.00"),
        hours_authorized=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        expected_amount=Decimal("400.00"),
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        candidate_name_snapshot="Dummy, Alpha",
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("8.00"),
        pay_rate=Decimal("50.0000"),
        line_amount=Decimal("400.00"),
        qb_po_line_id="DA-PO-301:1",
        po_line=po_line,
        worker=SimpleNamespace(qb_item_id="101", qb_tax_code_ref="NON"),
        match_status=MatchStatus.MATCHED,
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor=vendor,
        vendor_id=uuid4(),
        vendor_invoice_number="ABC101",
        invoice_date=date(2026, 4, 1),
        submitted_at=datetime(2026, 4, 8, 15, 30, tzinfo=UTC),
        currency_code="USD",
        status=VendorInvoiceStatus.VALIDATED,
        qb_bill_id=None,
        lines=[line],
        files=[],
        approved_at=None,
    )
    db = CommitFailureSession(invoice, fail_commit=False)
    quickbooks_client = RecordingQuickbooksClient()
    quickbooks_client.existing_query_result = [
        {
            "Id": "280",
            "SyncToken": "2",
            "DocNumber": "ABC101",
            "PrivateNote": (
                f"Portal invoice {invoice.vendor_invoice_number} | invoice_id={invoice.invoice_id}"
            ),
            "VendorRef": {"value": "56"},
            "TxnDate": "2026-04-08",
            "Line": [],
        }
    ]
    workflow_service = QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=quickbooks_client,
    )

    monkeypatch.setattr(
        workflow_service,
        "_persist_bill_response",
        lambda **kwargs: SimpleNamespace(
            qb_bill_id="280",
            qb_created_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
            synced_at=datetime(2026, 4, 8, 15, 31, tzinfo=UTC),
        ),
    )
    monkeypatch.setattr(workflow_service, "_upload_bill_attachment_if_available", lambda **kwargs: None)
    monkeypatch.setattr(workflow_service, "_apply_po_consumption", lambda **kwargs: [])
    monkeypatch.setattr(workflow_service, "_push_po_updates_to_quickbooks", lambda **kwargs: [])

    result = workflow_service.create_bill_for_validated_invoice(invoice_id=invoice.invoice_id)

    assert result.qb_bill_id == "280"
    assert result.data["reconciled_existing_bill"] is True
    assert len(quickbooks_client.calls) == 1
    assert quickbooks_client.calls[0]["company_path"] == "/query"


def test_create_bill_reuses_existing_quickbooks_bill_even_if_local_po_remaining_is_zero(monkeypatch) -> None:
    vendor = SimpleNamespace(qb_vendor_id="56", terms=[])
    po_line = SimpleNamespace(
        qb_po_id="248",
        qb_po_line_id="248:1",
        qb_item_ref="35",
        qb_tax_code_ref="NON",
        remaining_amount=Decimal("0.00"),
        hours_authorized=Decimal("80.00"),
        pay_rate=Decimal("62.0000"),
        expected_amount=Decimal("4960.00"),
    )
    line = SimpleNamespace(
        invoice_line_id=uuid4(),
        candidate_name_snapshot="Bansal, Rohit",
        week_start=date(2026, 3, 2),
        week_end=date(2026, 3, 8),
        hours_billed=Decimal("80.00"),
        pay_rate=Decimal("62.0000"),
        line_amount=Decimal("4960.00"),
        qb_po_line_id="248:1",
        po_line=po_line,
        worker=SimpleNamespace(qb_item_id="35", qb_tax_code_ref="NON"),
        match_status=MatchStatus.MATCHED,
    )
    invoice = SimpleNamespace(
        invoice_id=uuid4(),
        vendor=vendor,
        vendor_id=uuid4(),
        vendor_invoice_number="BR3",
        invoice_date=date(2026, 4, 18),
        submitted_at=datetime(2026, 4, 18, 17, 19, tzinfo=UTC),
        currency_code="USD",
        status=VendorInvoiceStatus.VALIDATED,
        qb_bill_id=None,
        lines=[line],
        files=[],
        approved_at=None,
    )
    db = CommitFailureSession(invoice, fail_commit=False)
    quickbooks_client = RecordingQuickbooksClient()
    quickbooks_client.existing_query_result = [
        {
            "Id": "280",
            "SyncToken": "1",
            "DocNumber": "BR3",
            "PrivateNote": (
                f"Portal invoice {invoice.vendor_invoice_number} | invoice_id={invoice.invoice_id}"
            ),
            "VendorRef": {"value": "56"},
            "TxnDate": "2026-04-18",
            "Line": [],
        }
    ]
    workflow_service = QuickbooksBillWorkflowService(
        db=db,
        quickbooks_client=quickbooks_client,
    )

    monkeypatch.setattr(
        workflow_service,
        "_persist_bill_response",
        lambda **kwargs: SimpleNamespace(
            qb_bill_id="280",
            qb_created_at=datetime(2026, 4, 18, 17, 20, tzinfo=UTC),
            synced_at=datetime(2026, 4, 18, 17, 20, tzinfo=UTC),
        ),
    )
    monkeypatch.setattr(workflow_service, "_upload_bill_attachment_if_available", lambda **kwargs: None)
    apply_po_consumption_calls = []
    monkeypatch.setattr(
        workflow_service,
        "_apply_po_consumption",
        lambda **kwargs: apply_po_consumption_calls.append(kwargs) or [],
    )
    monkeypatch.setattr(
        workflow_service,
        "_push_po_updates_to_quickbooks",
        lambda **kwargs: pytest.fail("PO updates should be skipped when reconciling an existing bill"),
    )

    result = workflow_service.create_bill_for_validated_invoice(invoice_id=invoice.invoice_id)

    assert result.qb_bill_id == "280"
    assert result.data["reconciled_existing_bill"] is True
    assert apply_po_consumption_calls


def test_upload_bill_attachment_if_available_uses_primary_invoice_pdf() -> None:
    class FakeQuickbooksClient:
        def __init__(self) -> None:
            self.upload_calls = []

        def upload_company_file(self, **kwargs):
            self.upload_calls.append(kwargs)
            return {"Attachable": {"Id": "ATT-1"}}

    class FakeStorageService:
        def download_attachment(self, *, bucket_name, storage_path):
            assert bucket_name == "vendor-invoice"
            assert storage_path == "vendor-invoices/file.pdf"
            return b"%PDF-1.7"

    client = FakeQuickbooksClient()
    workflow_service = QuickbooksBillWorkflowService(
        db=SimpleNamespace(),
        quickbooks_client=client,
        storage_service=FakeStorageService(),
    )
    invoice_file = VendorInvoiceFile(
        invoice_file_id=uuid4(),
        invoice_id=uuid4(),
        uploaded_by_user_id=uuid4(),
        attachment_type=AttachmentType.INVOICE_PDF,
        file_name="invoice.pdf",
        content_type="application/pdf",
        bucket_name="vendor-invoice",
        storage_path="vendor-invoices/file.pdf",
        storage_url="https://example.com/file.pdf",
        is_primary=True,
        is_active=True,
    )
    invoice = SimpleNamespace(files=[invoice_file])

    result = workflow_service._upload_bill_attachment_if_available(
        invoice=invoice,
        realm_id="9341456620414232",
        qb_bill_id="149",
    )

    assert result is not None
    assert result["uploaded"] is True
    assert len(client.upload_calls) == 1
    upload_call = client.upload_calls[0]
    assert upload_call["realm_id"] == "9341456620414232"
    assert upload_call["file_name"] == "invoice.pdf"
    assert upload_call["metadata"]["AttachableRef"][0]["EntityRef"] == {
        "type": "Bill",
        "value": "149",
    }


def test_create_bill_endpoint_uses_internal_auth(client: TestClient) -> None:
    class DummyInvoiceService:
        def close_invoice_issue_ticket(self, *, invoice_id, resolution_message):
            assert invoice_id is not None
            assert resolution_message
            return None

    invoice_id = uuid4()
    app.dependency_overrides[get_current_internal_user] = lambda: SimpleNamespace(
        internal_user_id=uuid4(),
        role=InternalUserRole.SUPER_ADMIN,
    )
    app.dependency_overrides[get_vendor_invoice_service] = lambda: DummyInvoiceService()
    app.dependency_overrides[get_quickbooks_bill_workflow_service] = (
        lambda: DummyBillWorkflowService()
    )

    response = client.post(f"/api/v1/axiom/vendor-invoices/{invoice_id}/create-bill")

    assert response.status_code == 200
    payload = response.json()
    assert payload["invoice_id"] == str(invoice_id)
    assert payload["qb_bill_id"] == "149"
    assert payload["status"] == "QB_CREATED"
    assert payload["realm_id"] == "9341456620414232"

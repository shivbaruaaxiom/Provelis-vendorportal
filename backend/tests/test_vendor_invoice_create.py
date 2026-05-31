from __future__ import annotations

import io
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_vendor_user, get_vendor_invoice_service
from app.main import app


class FakeVendorInvoiceService:
    def __init__(self) -> None:
        self.captured_invoice_number = None
        self.captured_invoice_date = None
        self.captured_invoice_month = None
        self.captured_lines = None
        self.captured_files = None

    def create_vendor_invoice(self, **kwargs):
        self.captured_invoice_number = kwargs["invoice_number"]
        self.captured_invoice_date = kwargs["invoice_date"]
        self.captured_invoice_month = kwargs["invoice_month"]
        self.captured_lines = kwargs["lines"]
        self.captured_files = kwargs["files"]
        return {
            "invoice_id": str(uuid4()),
            "vendor_invoice_number": kwargs["invoice_number"],
            "status": "SUBMITTED",
            "total_amount": "2600.00",
        }


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def test_vendor_invoice_create_accepts_multipart_submission(client: TestClient) -> None:
    fake_service = FakeVendorInvoiceService()
    app.dependency_overrides[get_current_vendor_user] = lambda: SimpleNamespace(
        vendor_id=uuid4(),
        user_id=uuid4(),
        vendor=SimpleNamespace(currency_code="USD"),
    )
    app.dependency_overrides[get_vendor_invoice_service] = lambda: fake_service

    response = client.post(
        "/api/v1/vendor/invoices",
        data={
            "invoice_number": "INV-1001",
            "invoice_date": "2026-02-14",
            "invoice_month": "2026-02-01",
            "lines_json": (
                '[{"qb_po_line_id":"po-line-1","external_worker_id":"CGEMWK-1024",'
                '"candidate_name_snapshot":"Rajesh Kumar","week_start":"2026-02-02",'
                '"week_end":"2026-02-08","hours_billed":"40","pay_rate":"65"}]'
            ),
            "document_types": ["INVOICE_PDF"],
        },
        files={"documents": ("invoice.pdf", io.BytesIO(b"pdf-bytes"), "application/pdf")},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "SUBMITTED"
    assert fake_service.captured_invoice_number == "INV-1001"
    assert fake_service.captured_invoice_date.isoformat() == "2026-02-14"
    assert fake_service.captured_invoice_month.isoformat() == "2026-02-01"
    assert len(fake_service.captured_lines) == 1
    assert fake_service.captured_lines[0].candidate_name_snapshot == "Rajesh Kumar"
    assert len(fake_service.captured_files) == 1
    assert fake_service.captured_files[0].attachment_type == "INVOICE_PDF"

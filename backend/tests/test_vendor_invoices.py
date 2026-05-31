from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.sql.elements import BinaryExpression, BooleanClauseList

from app.api.dependencies import (
    get_current_vendor_user,
    get_db_session,
    get_vendor_invoice_status_service,
)
from app.core.security import create_access_token
from app.main import app
from app.models.enums import VendorStatus, VendorUserRole
from app.models.quickbooks_bill import QuickbooksBill
from app.models.quickbooks_bill_payment import QuickbooksBillPayment
from app.models.quickbooks_bill_payment_link import QuickbooksBillPaymentLink
from app.models.vendor import Vendor
from app.models.vendor_user import VendorUser
from app.services.vendor_invoices import VendorInvoiceStatusService


class FakeQuery:
    def __init__(self, session: FakeSession, model) -> None:
        self._session = session
        self._model = model
        self._criteria: list[object] = []
        self._joined_model = None

    def options(self, *_args, **_kwargs) -> FakeQuery:
        return self

    def join(self, model, *_args, **_kwargs) -> FakeQuery:
        self._joined_model = model
        return self

    def filter(self, *criteria) -> FakeQuery:
        self._criteria.extend(criteria)
        return self

    def all(self):
        items = list(self._session.store.get(self._model, []))
        return [item for item in items if self._matches_all(item)]

    def first(self):
        items = self.all()
        return items[0] if items else None

    def _matches_all(self, item: object) -> bool:
        for criterion in self._criteria:
            if not self._evaluate(criterion, item):
                return False
        return True

    def _evaluate(self, criterion: object, item: object) -> bool:
        if isinstance(criterion, BooleanClauseList):
            op_name = getattr(criterion.operator, "__name__", "")
            clauses = list(criterion.clauses)
            if op_name == "or_":
                return any(self._evaluate(clause, item) for clause in clauses)
            return all(self._evaluate(clause, item) for clause in clauses)

        if isinstance(criterion, BinaryExpression):
            left_key = getattr(criterion.left, "key", None)
            left_table = getattr(getattr(criterion.left, "table", None), "name", None)
            left_value = self._value_for_column(item=item, table_name=left_table, key=left_key)
            right_value = self._extract_right_value(criterion.right)
            op_name = getattr(criterion.operator, "__name__", "")

            if op_name == "eq":
                return left_value == right_value
            if op_name == "in_op":
                if right_value is None:
                    return False
                return left_value in right_value
            if op_name == "is_":
                return left_value is right_value

        return True

    def _value_for_column(self, *, item: object, table_name: str | None, key: str | None):
        if key is None:
            return None
        if (
            self._model is QuickbooksBillPaymentLink
            and self._joined_model is QuickbooksBillPayment
            and table_name == QuickbooksBillPayment.__tablename__
        ):
            payment = self._session.bill_payment_by_id.get(item.qb_bill_payment_id)
            if payment is None:
                return None
            return getattr(payment, key, None)
        return getattr(item, key, None)

    @staticmethod
    def _extract_right_value(right: object):
        if hasattr(right, "value"):
            return right.value
        return right


class FakeSession:
    def __init__(self) -> None:
        self.store = {
            Vendor: [],
            VendorUser: [],
            QuickbooksBill: [],
            QuickbooksBillPayment: [],
            QuickbooksBillPaymentLink: [],
        }

    @property
    def bill_payment_by_id(self) -> dict[str, QuickbooksBillPayment]:
        return {
            payment.qb_bill_payment_id: payment
            for payment in self.store[QuickbooksBillPayment]
        }

    def add(self, instance) -> None:
        bucket = self.store[type(instance)]
        if instance not in bucket:
            bucket.append(instance)

    def query(self, model) -> FakeQuery:
        return FakeQuery(self, model)


def _vendor(*, vendor_id: UUID, qb_vendor_id: str) -> Vendor:
    return Vendor(
        vendor_id=vendor_id,
        vendor_name=f"Vendor-{qb_vendor_id}",
        qb_vendor_id=qb_vendor_id,
        status=VendorStatus.ACTIVE,
    )


def _vendor_user(*, user_id: UUID, vendor: Vendor) -> VendorUser:
    user = VendorUser(
        user_id=user_id,
        vendor_id=vendor.vendor_id,
        email=f"{vendor.qb_vendor_id}@example.com",
        full_name="Vendor User",
        role=VendorUserRole.VENDOR_ADMIN,
        is_active=True,
    )
    user.vendor = vendor
    return user


def _bill(
    *,
    qb_bill_id: str,
    vendor_id: UUID,
    total_amount: Decimal | None,
    balance_amount: Decimal | None,
    txn_date: date = date(2026, 3, 1),
) -> QuickbooksBill:
    return QuickbooksBill(
        qb_bill_id=qb_bill_id,
        vendor_id=vendor_id,
        doc_number=qb_bill_id,
        qb_vendor_ref="qb-vendor",
        txn_date=txn_date,
        currency_code="USD",
        total_amount=total_amount,
        balance_amount=balance_amount,
        private_note=None,
        memo=None,
    )


def _payment(*, payment_id: str, vendor_id: UUID | None) -> QuickbooksBillPayment:
    return QuickbooksBillPayment(
        qb_bill_payment_id=payment_id,
        vendor_id=vendor_id,
        qb_vendor_ref="qb-vendor",
        currency_code="USD",
        total_amount=None,
    )


def _link(
    *,
    payment_id: str,
    qb_bill_id: str | None,
    linked_txn_id: str,
    linked_txn_type: str = "Bill",
) -> QuickbooksBillPaymentLink:
    return QuickbooksBillPaymentLink(
        link_id=uuid4(),
        qb_bill_payment_id=payment_id,
        qb_bill_id=qb_bill_id,
        linked_txn_id=linked_txn_id,
        linked_txn_type=linked_txn_type,
        linked_txn_line_id=None,
        linked_amount=None,
        detail_json=None,
        created_at=datetime.now(UTC),
    )


@pytest.fixture(autouse=True)
def clear_dependency_overrides() -> None:
    app.dependency_overrides = {}
    yield
    app.dependency_overrides = {}


def _override_vendor_context(*, session: FakeSession, vendor_id: UUID) -> None:
    app.dependency_overrides[get_current_vendor_user] = lambda: SimpleNamespace(
        vendor_id=vendor_id
    )
    app.dependency_overrides[get_vendor_invoice_status_service] = (
        lambda: VendorInvoiceStatusService(db=session)
    )


def test_vendor_invoice_status_returns_only_authenticated_vendor_rows(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_a_id = uuid4()
    vendor_b_id = uuid4()
    session.add(_bill(qb_bill_id="A-001", vendor_id=vendor_a_id, total_amount=Decimal("100"), balance_amount=Decimal("0")))
    session.add(_bill(qb_bill_id="B-001", vendor_id=vendor_b_id, total_amount=Decimal("200"), balance_amount=Decimal("200")))
    _override_vendor_context(session=session, vendor_id=vendor_a_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    payload = response.json()
    assert [item["invoice_id"] for item in payload["invoices"]] == ["A-001"]


def test_vendor_invoice_status_maps_paid_when_balance_is_zero_or_less(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="PAID-001",
            vendor_id=vendor_id,
            total_amount=Decimal("100.00"),
            balance_amount=Decimal("0.00"),
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "paid"


def test_vendor_invoice_status_maps_pending_for_unpaid_balance(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="UNPAID-001",
            vendor_id=vendor_id,
            total_amount=Decimal("150.00"),
            balance_amount=Decimal("150.00"),
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "pending"


def test_vendor_invoice_status_maps_pending_from_payment_link_evidence(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="LINKED-001",
            vendor_id=vendor_id,
            total_amount=None,
            balance_amount=None,
        )
    )
    session.add(_payment(payment_id="PAY-001", vendor_id=vendor_id))
    session.add(_link(payment_id="PAY-001", qb_bill_id="LINKED-001", linked_txn_id="LINKED-001"))
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "pending"


def test_vendor_invoice_status_maps_unknown_without_balance_or_link_evidence(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="UNKNOWN-001",
            vendor_id=vendor_id,
            total_amount=None,
            balance_amount=None,
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "unknown"


def test_vendor_invoice_status_ignores_cross_vendor_bill_payment_evidence(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_a_id = uuid4()
    vendor_b_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="XV-001",
            vendor_id=vendor_a_id,
            total_amount=None,
            balance_amount=None,
        )
    )
    # Security-sensitive: linkage from an explicitly different vendor must not
    # influence vendor A invoice status inference.
    session.add(_payment(payment_id="PAY-XV", vendor_id=vendor_b_id))
    session.add(_link(payment_id="PAY-XV", qb_bill_id="XV-001", linked_txn_id="XV-001"))
    _override_vendor_context(session=session, vendor_id=vendor_a_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "unknown"


def test_vendor_invoice_status_does_not_surface_unmapped_records_without_bill_anchor(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(_payment(payment_id="PAY-ORPHAN", vendor_id=None))
    session.add(
        _link(
            payment_id="PAY-ORPHAN",
            qb_bill_id="UNMAPPED-BILL",
            linked_txn_id="UNMAPPED-BILL",
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"] == []


def test_vendor_invoice_status_ignores_null_vendor_payment_as_supporting_evidence(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="NULL-VENDOR-LINK-001",
            vendor_id=vendor_id,
            total_amount=None,
            balance_amount=None,
        )
    )
    # Current safer rule: vendor_id=NULL payments do NOT contribute supporting
    # evidence. Row scope remains anchored to qb_bills.vendor_id.
    session.add(_payment(payment_id="PAY-NULL", vendor_id=None))
    session.add(
        _link(
            payment_id="PAY-NULL",
            qb_bill_id="NULL-VENDOR-LINK-001",
            linked_txn_id="NULL-VENDOR-LINK-001",
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_id)

    response = client.get("/api/v1/vendor/invoices/status")

    assert response.status_code == 200
    assert response.json()["invoices"][0]["status"] == "unknown"


def test_vendor_invoice_status_linkage_cannot_introduce_out_of_scope_bill_rows(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_a_id = uuid4()
    vendor_b_id = uuid4()
    session.add(
        _bill(
            qb_bill_id="B-OUT-001",
            vendor_id=vendor_b_id,
            total_amount=None,
            balance_amount=None,
        )
    )
    session.add(_payment(payment_id="PAY-B-OUT", vendor_id=vendor_b_id))
    session.add(
        _link(
            payment_id="PAY-B-OUT",
            qb_bill_id="B-OUT-001",
            linked_txn_id="B-OUT-001",
        )
    )
    _override_vendor_context(session=session, vendor_id=vendor_a_id)

    response = client.get("/api/v1/vendor/invoices/status")

    # Security-sensitive: linkage records must never widen row scope beyond
    # qb_bills.vendor_id == current_vendor_user.vendor_id.
    assert response.status_code == 200
    assert response.json()["invoices"] == []


def test_vendor_invoice_status_rejects_token_vendor_mismatch(
    client: TestClient,
) -> None:
    session = FakeSession()
    vendor_a = _vendor(vendor_id=uuid4(), qb_vendor_id="A")
    vendor_b = _vendor(vendor_id=uuid4(), qb_vendor_id="B")
    session.add(vendor_a)
    session.add(vendor_b)

    user = _vendor_user(user_id=uuid4(), vendor=vendor_a)
    session.add(user)

    token = create_access_token(
        {
            "sub": str(user.user_id),
            "user_id": str(user.user_id),
            "user_type": "vendor",
            "vendor_id": str(vendor_b.vendor_id),
        }
    )

    app.dependency_overrides[get_db_session] = lambda: session
    app.dependency_overrides[get_vendor_invoice_status_service] = (
        lambda: VendorInvoiceStatusService(db=session)
    )

    response = client.get(
        "/api/v1/vendor/invoices/status",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid authentication token."

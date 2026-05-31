from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.models.enums import (
    ComplianceDocumentStatus,
    QuickbooksSyncStatus,
    VendorInvoiceStatus,
    VendorStatus,
)
from app.models.quickbooks_connection import QuickbooksConnection
from app.models.quickbooks_sync_run import QuickbooksSyncRun
from app.models.quickbooks_sync_state import QuickbooksSyncState
from app.models.ticket import Ticket, TicketPriority, TicketStatus
from app.models.vendor import Vendor
from app.models.vendor_compliance_document import (
    VendorComplianceDocument,
    VendorComplianceDocumentEvent,
)
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_user import VendorUser


PENDING_AXIOM_REVIEW_STATUSES = (
    VendorInvoiceStatus.SUBMITTED,
    VendorInvoiceStatus.UNDER_VALIDATION,
)
NEEDS_VENDOR_ACTION_STATUSES = (
    VendorInvoiceStatus.CORRECTION_NEEDED,
    VendorInvoiceStatus.EXCEPTION,
)
PAYABLE_STATUSES = (
    VendorInvoiceStatus.PAYABLE,
    VendorInvoiceStatus.PARTIALLY_PAYABLE,
    VendorInvoiceStatus.APPROVED_AWAITING_CLIENT_PAYMENT,
)
PAID_STATUSES = (
    VendorInvoiceStatus.PAID,
    VendorInvoiceStatus.PARTIALLY_PAID,
)
OPEN_TICKET_STATUSES = (
    TicketStatus.NEW,
    TicketStatus.OPEN,
    TicketStatus.WAITING_ON_AXIOM,
    TicketStatus.WAITING_ON_VENDOR,
)
ACTIVE_AXIOM_TICKET_STATUSES = (
    TicketStatus.NEW,
    TicketStatus.OPEN,
    TicketStatus.WAITING_ON_AXIOM,
)


class DashboardService:
    def __init__(self, *, db: Session) -> None:
        self._db = db

    def build_dashboard(self) -> dict:
        now = datetime.now(UTC)
        today = now.date()
        start_of_month = today.replace(day=1)
        seven_days_ago = now - timedelta(days=7)
        thirty_days_ago = now - timedelta(days=30)
        fourteen_days_ago = today - timedelta(days=13)

        return {
            "generated_at": now,
            "vendors": self._vendor_metrics(thirty_days_ago=thirty_days_ago),
            "invoices": self._invoice_metrics(
                today=today,
                start_of_month=start_of_month,
                fourteen_days_ago=fourteen_days_ago,
            ),
            "tickets": self._ticket_metrics(
                seven_days_ago=seven_days_ago,
                fourteen_days_ago=fourteen_days_ago,
            ),
            "compliance": self._compliance_metrics(today=today),
            "quickbooks": self._quickbooks_metrics(now=now),
            "recent_activity": self._recent_activity(),
        }

    def _vendor_metrics(self, *, thirty_days_ago: datetime) -> dict:
        active = sa.func.count(
            sa.case((Vendor.status == VendorStatus.ACTIVE, 1))
        )
        inactive = sa.func.count(
            sa.case((Vendor.status == VendorStatus.INACTIVE, 1))
        )
        created_recent = sa.func.count(
            sa.case((Vendor.created_at >= thirty_days_ago, 1))
        )
        row = self._db.query(
            sa.func.count(Vendor.vendor_id).label("total"),
            active.label("active"),
            inactive.label("inactive"),
            created_recent.label("created_recent"),
        ).one()

        active_users = self._db.query(sa.func.count(VendorUser.user_id)).filter(
            VendorUser.is_active.is_(True)
        ).scalar() or 0

        return {
            "total": int(row.total or 0),
            "active": int(row.active or 0),
            "inactive": int(row.inactive or 0),
            "created_last_30d": int(row.created_recent or 0),
            "active_users": int(active_users),
        }

    def _invoice_metrics(
        self,
        *,
        today: date,
        start_of_month: date,
        fourteen_days_ago: date,
    ) -> dict:
        status_rows = (
            self._db.query(
                VendorInvoice.status,
                sa.func.count(VendorInvoice.invoice_id).label("count"),
                sa.func.coalesce(
                    sa.func.sum(VendorInvoice.total_amount), 0
                ).label("total"),
            )
            .group_by(VendorInvoice.status)
            .all()
        )
        by_status = [
            {
                "status": row.status.value,
                "count": int(row.count or 0),
                "total_amount": Decimal(row.total or 0),
            }
            for row in status_rows
        ]
        status_counts: dict[VendorInvoiceStatus, int] = {row.status: int(row.count or 0) for row in status_rows}
        status_amounts: dict[VendorInvoiceStatus, Decimal] = {
            row.status: Decimal(row.total or 0) for row in status_rows
        }

        pending_axiom_review = sum(
            status_counts.get(status, 0) for status in PENDING_AXIOM_REVIEW_STATUSES
        )
        needs_vendor_action = sum(
            status_counts.get(status, 0) for status in NEEDS_VENDOR_ACTION_STATUSES
        )
        payable = sum(status_counts.get(status, 0) for status in PAYABLE_STATUSES)
        total_payable_amount = sum(
            (status_amounts.get(status, Decimal(0)) for status in PAYABLE_STATUSES),
            Decimal(0),
        )

        paid_this_month = (
            self._db.query(sa.func.count(VendorInvoice.invoice_id))
            .filter(VendorInvoice.status.in_(PAID_STATUSES))
            .filter(VendorInvoice.paid_at.isnot(None))
            .filter(sa.func.date(VendorInvoice.paid_at) >= start_of_month)
            .scalar()
        ) or 0
        total_paid_this_month = (
            self._db.query(sa.func.coalesce(sa.func.sum(VendorInvoice.total_amount), 0))
            .filter(VendorInvoice.status.in_(PAID_STATUSES))
            .filter(VendorInvoice.paid_at.isnot(None))
            .filter(sa.func.date(VendorInvoice.paid_at) >= start_of_month)
            .scalar()
        ) or Decimal(0)

        submitted_this_month = (
            self._db.query(sa.func.count(VendorInvoice.invoice_id))
            .filter(VendorInvoice.submitted_at.isnot(None))
            .filter(sa.func.date(VendorInvoice.submitted_at) >= start_of_month)
            .scalar()
        ) or 0

        submission_rows = (
            self._db.query(
                sa.func.date(VendorInvoice.submitted_at).label("day"),
                sa.func.count(VendorInvoice.invoice_id).label("count"),
            )
            .filter(VendorInvoice.submitted_at.isnot(None))
            .filter(sa.func.date(VendorInvoice.submitted_at) >= fourteen_days_ago)
            .group_by(sa.func.date(VendorInvoice.submitted_at))
            .all()
        )
        submission_trend = _build_trend_series(
            rows=[(row.day, int(row.count or 0)) for row in submission_rows],
            start=fourteen_days_ago,
            end=today,
        )

        return {
            "by_status": by_status,
            "pending_axiom_review": int(pending_axiom_review),
            "needs_vendor_action": int(needs_vendor_action),
            "payable": int(payable),
            "paid_this_month": int(paid_this_month),
            "submitted_this_month": int(submitted_this_month),
            "total_payable_amount": Decimal(total_payable_amount),
            "total_paid_this_month": Decimal(total_paid_this_month),
            "submission_trend": submission_trend,
        }

    def _ticket_metrics(
        self,
        *,
        seven_days_ago: datetime,
        fourteen_days_ago: date,
    ) -> dict:
        status_rows = (
            self._db.query(
                Ticket.status,
                sa.func.count(Ticket.ticket_id).label("count"),
            )
            .group_by(Ticket.status)
            .all()
        )
        status_counts: dict[TicketStatus, int] = {
            row.status: int(row.count or 0) for row in status_rows
        }
        open_total = sum(status_counts.get(status, 0) for status in OPEN_TICKET_STATUSES)
        waiting_on_axiom = status_counts.get(TicketStatus.WAITING_ON_AXIOM, 0)
        waiting_on_vendor = status_counts.get(TicketStatus.WAITING_ON_VENDOR, 0)

        resolved_last_7d = (
            self._db.query(sa.func.count(Ticket.ticket_id))
            .filter(Ticket.resolved_at.isnot(None))
            .filter(Ticket.resolved_at >= seven_days_ago)
            .scalar()
        ) or 0

        urgent_open = (
            self._db.query(sa.func.count(Ticket.ticket_id))
            .filter(Ticket.status.in_(ACTIVE_AXIOM_TICKET_STATUSES))
            .filter(Ticket.priority.in_((TicketPriority.URGENT, TicketPriority.HIGH)))
            .scalar()
        ) or 0

        category_rows = (
            self._db.query(
                Ticket.category,
                sa.func.count(Ticket.ticket_id).label("count"),
            )
            .filter(Ticket.status.in_(OPEN_TICKET_STATUSES))
            .group_by(Ticket.category)
            .all()
        )
        by_category = [
            {"key": row.category.value, "count": int(row.count or 0)}
            for row in category_rows
        ]
        by_category.sort(key=lambda item: item["count"], reverse=True)

        priority_rows = (
            self._db.query(
                Ticket.priority,
                sa.func.count(Ticket.ticket_id).label("count"),
            )
            .filter(Ticket.status.in_(OPEN_TICKET_STATUSES))
            .group_by(Ticket.priority)
            .all()
        )
        by_priority = [
            {"key": row.priority.value, "count": int(row.count or 0)}
            for row in priority_rows
        ]

        creation_rows = (
            self._db.query(
                sa.func.date(Ticket.created_at).label("day"),
                sa.func.count(Ticket.ticket_id).label("count"),
            )
            .filter(sa.func.date(Ticket.created_at) >= fourteen_days_ago)
            .group_by(sa.func.date(Ticket.created_at))
            .all()
        )
        creation_trend = _build_trend_series(
            rows=[(row.day, int(row.count or 0)) for row in creation_rows],
            start=fourteen_days_ago,
            end=date.today(),
        )

        return {
            "open": int(open_total),
            "waiting_on_axiom": int(waiting_on_axiom),
            "waiting_on_vendor": int(waiting_on_vendor),
            "resolved_last_7d": int(resolved_last_7d),
            "urgent_open": int(urgent_open),
            "by_category": by_category,
            "by_priority": by_priority,
            "creation_trend": creation_trend,
        }

    def _compliance_metrics(self, *, today: date) -> dict:
        rows = (
            self._db.query(
                VendorComplianceDocument.status,
                sa.func.count(VendorComplianceDocument.document_id).label("count"),
            )
            .group_by(VendorComplianceDocument.status)
            .all()
        )
        counts: dict[ComplianceDocumentStatus, int] = {
            row.status: int(row.count or 0) for row in rows
        }

        pending_review = (
            counts.get(ComplianceDocumentStatus.PENDING_REVIEW, 0)
            + counts.get(ComplianceDocumentStatus.PENDING_REPLACEMENT_REVIEW, 0)
        )
        approved = counts.get(ComplianceDocumentStatus.APPROVED, 0)
        rejected = counts.get(ComplianceDocumentStatus.REJECTED, 0)
        expired = counts.get(ComplianceDocumentStatus.EXPIRED, 0)
        missing_required = (
            self._db.query(sa.func.count(VendorComplianceDocument.document_id))
            .filter(VendorComplianceDocument.status == ComplianceDocumentStatus.MISSING)
            .filter(VendorComplianceDocument.is_required.is_(True))
            .scalar()
        ) or 0

        expiring_in_30d = (
            self._db.query(sa.func.count(VendorComplianceDocument.document_id))
            .filter(VendorComplianceDocument.status == ComplianceDocumentStatus.APPROVED)
            .filter(VendorComplianceDocument.expires_at.isnot(None))
            .filter(VendorComplianceDocument.expires_at >= today)
            .filter(VendorComplianceDocument.expires_at <= today + timedelta(days=30))
            .scalar()
        ) or 0

        return {
            "pending_review": int(pending_review),
            "approved": int(approved),
            "rejected": int(rejected),
            "missing_required": int(missing_required),
            "expired": int(expired),
            "expiring_in_30d": int(expiring_in_30d),
        }

    def _quickbooks_metrics(self, *, now: datetime) -> dict:
        connections = (
            self._db.query(QuickbooksConnection)
            .order_by(QuickbooksConnection.connected_at.desc())
            .all()
        )
        connection_payload = [
            {
                "realm_id": conn.realm_id,
                "environment": conn.environment,
                "is_active": bool(conn.is_active),
                "connected_at": conn.connected_at,
            }
            for conn in connections
        ]

        entity_states = (
            self._db.query(QuickbooksSyncState)
            .order_by(
                QuickbooksSyncState.qb_environment.asc().nullslast(),
                QuickbooksSyncState.entity_name.asc(),
            )
            .all()
        )
        entity_payload = [
            {
                "entity_name": state.entity_name,
                "environment": state.qb_environment,
                "last_status": state.last_status.value,
                "last_successful_sync_at": state.last_successful_sync_at,
                "last_started_at": state.last_started_at,
                "last_error": state.last_error,
            }
            for state in entity_states
        ]

        running_count = (
            self._db.query(sa.func.count(QuickbooksSyncRun.sync_run_id))
            .filter(QuickbooksSyncRun.status == QuickbooksSyncStatus.RUNNING)
            .scalar()
        ) or 0
        failed_last_24h = (
            self._db.query(sa.func.count(QuickbooksSyncRun.sync_run_id))
            .filter(QuickbooksSyncRun.status == QuickbooksSyncStatus.FAILED)
            .filter(QuickbooksSyncRun.started_at >= now - timedelta(hours=24))
            .scalar()
        ) or 0

        return {
            "connections": connection_payload,
            "entity_states": entity_payload,
            "running_count": int(running_count),
            "failed_last_24h": int(failed_last_24h),
        }

    def _recent_activity(self, *, limit: int = 8) -> list[dict]:
        items: list[dict] = []

        invoice_rows = (
            self._db.query(
                VendorInvoice.invoice_id,
                VendorInvoice.vendor_invoice_number,
                VendorInvoice.submitted_at,
                Vendor.vendor_name,
            )
            .join(Vendor, Vendor.vendor_id == VendorInvoice.vendor_id)
            .filter(VendorInvoice.submitted_at.isnot(None))
            .order_by(VendorInvoice.submitted_at.desc())
            .limit(limit)
            .all()
        )
        for row in invoice_rows:
            items.append(
                {
                    "type": "invoice_submitted",
                    "label": f"Invoice {row.vendor_invoice_number} submitted",
                    "vendor_name": row.vendor_name,
                    "at": row.submitted_at,
                    "href": f"/axiom/invoice-review/{row.invoice_id}",
                }
            )

        ticket_rows = (
            self._db.query(
                Ticket.ticket_id,
                Ticket.ticket_number,
                Ticket.subject,
                Ticket.created_at,
                Vendor.vendor_name,
            )
            .join(Vendor, Vendor.vendor_id == Ticket.vendor_id)
            .order_by(Ticket.created_at.desc())
            .limit(limit)
            .all()
        )
        for row in ticket_rows:
            items.append(
                {
                    "type": "ticket_created",
                    "label": f"{row.ticket_number} – {row.subject}",
                    "vendor_name": row.vendor_name,
                    "at": row.created_at,
                    "href": f"/axiom/tickets/{row.ticket_id}",
                }
            )

        compliance_rows = (
            self._db.query(
                VendorComplianceDocumentEvent.event_id,
                VendorComplianceDocumentEvent.event_type,
                VendorComplianceDocumentEvent.created_at,
                Vendor.vendor_name,
                VendorComplianceDocument.label,
                VendorComplianceDocument.document_id,
                Vendor.vendor_id,
            )
            .join(
                VendorComplianceDocument,
                VendorComplianceDocument.document_id
                == VendorComplianceDocumentEvent.document_id,
            )
            .join(Vendor, Vendor.vendor_id == VendorComplianceDocumentEvent.vendor_id)
            .filter(
                VendorComplianceDocumentEvent.event_type.in_(
                    ("APPROVED", "REJECTED", "UPLOADED", "REPLACEMENT_UPLOADED")
                )
            )
            .order_by(VendorComplianceDocumentEvent.created_at.desc())
            .limit(limit)
            .all()
        )
        for row in compliance_rows:
            event_value = (
                row.event_type.value if hasattr(row.event_type, "value") else str(row.event_type)
            )
            label = f"{row.label} {event_value.lower().replace('_', ' ')}"
            items.append(
                {
                    "type": f"compliance_{event_value.lower()}",
                    "label": label,
                    "vendor_name": row.vendor_name,
                    "at": row.created_at,
                    "href": f"/axiom/vendors/{row.vendor_id}",
                }
            )

        items.sort(key=lambda item: item["at"], reverse=True)
        return items[: limit * 2]


def _build_trend_series(
    *,
    rows: list[tuple[date, int]],
    start: date,
    end: date,
) -> list[dict]:
    counts: dict[date, int] = {}
    for day, count in rows:
        if isinstance(day, datetime):
            day = day.date()
        counts[day] = count
    series: list[dict] = []
    cursor = start
    while cursor <= end:
        series.append({"date": cursor, "count": counts.get(cursor, 0)})
        cursor = cursor + timedelta(days=1)
    return series

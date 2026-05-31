from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session, joinedload

from app.models.enums import VendorUserRole
from app.models.internal_user import InternalUser
from app.models.ticket import Ticket
from app.models.ticket_attachment import AttachmentUploaderType, TicketAttachment
from app.models.ticket_event import TicketEvent
from app.models.ticket_link import TicketLink
from app.models.ticket_message import TicketMessage
from app.models.vendor_compliance_document import (
    VendorComplianceDocument,
    VendorComplianceDocumentVersion,
)
from app.models.vendor_invoice import VendorInvoice
from app.models.vendor_user import VendorUser
from app.schemas.tickets import (
    TicketActorSummary,
    TicketAttachmentResponse,
    TicketComplianceDocumentLinkRequest,
    TicketCreateRequest,
    TicketDetailResponse,
    TicketEventResponse,
    TicketLifecycleSummary,
    TicketListItem,
    TicketMessageCreateRequest,
    TicketMessageResponse,
    TicketUpdateRequest,
)
from app.services.email_delivery import (
    EmailDeliveryError,
    VendorTicketStatusEmailMessage,
    VendorTicketStatusEmailSender,
)
from app.services.storage import AzureBlobStorageService, StoredFile, StorageServiceError

logger = logging.getLogger(__name__)


class TicketingServiceError(Exception):
    """Raised when ticketing service operations fail."""

    def __init__(self, detail: str, *, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass(slots=True)
class _ActorContext:
    user_id: UUID | None
    user_type: str
    display_name: str | None


@dataclass(slots=True)
class TicketAttachmentCreate:
    file_name: str
    content_type: str
    file_size: int
    file_data: bytes


@dataclass(slots=True)
class _TicketLinkCreate:
    link_type: str
    entity_id: UUID
    entity_version_id: UUID | None
    label_snapshot: str | None
    metadata: dict[str, Any]


@dataclass(slots=True)
class _VendorTicketRecipient:
    user_id: UUID | None
    email: str
    name: str


def _actor_from_vendor_user(user: VendorUser) -> _ActorContext:
    return _ActorContext(
        user_id=user.user_id,
        user_type="VENDOR",
        display_name=user.full_name,
    )


def _actor_from_internal_user(user: InternalUser) -> _ActorContext:
    return _ActorContext(
        user_id=user.internal_user_id,
        user_type="INTERNAL",
        display_name=user.full_name,
    )


class TicketingService:
    """Service layer for ticket create/read/update and message operations."""

    _MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024
    _MAX_ATTACHMENTS = 5
    _VALID_TICKET_PRIORITIES = {"LOW", "NORMAL", "HIGH", "URGENT"}
    _VALID_TICKET_STATUSES = {
        "NEW",
        "OPEN",
        "WAITING_ON_AXIOM",
        "WAITING_ON_VENDOR",
        "RESOLVED",
        "CLOSED",
    }
    _VALID_TICKET_CATEGORIES = {
        "INVOICE_SUBMISSION_HELP",
        "INVOICE_STATUS",
        "COMPLIANCE_DOCUMENT_ISSUE",
        "PO_NOT_FOUND",
        "PO_MISMATCH",
        "HOURS_DISPUTE",
        "RATE_DISPUTE",
        "PAYMENT_QUERY",
        "TECH_SUPPORT",
        "OTHER",
    }
    _TERMINAL_STATUSES = {"CLOSED"}
    AUTO_CLOSE_WARNING_BUSINESS_DAYS = 3
    AUTO_CLOSE_DAYS = 5
    AUTO_CLOSE_GRACE_BUSINESS_DAYS = 2
    _AUTO_CLOSE_ELIGIBLE_STATUSES = {"WAITING_ON_VENDOR", "RESOLVED"}
    _VENDOR_VISIBLE_EVENT_TYPES = {
        "CREATED",
        "REPLIED",
        "STATUS_CHANGED",
        "CLOSED",
        "REOPENED",
        "AUTO_CLOSE_WARNING_SENT",
    }

    def __init__(
        self,
        *,
        db: Session,
        storage_service: AzureBlobStorageService,
        email_sender: VendorTicketStatusEmailSender | None = None,
    ) -> None:
        self._db = db
        self._storage_service = storage_service
        self._email_sender = email_sender

    def create_vendor_ticket(
        self,
        *,
        current_vendor_user: VendorUser,
        payload: TicketCreateRequest,
        attachments: list[TicketAttachmentCreate] | None = None,
    ) -> Ticket:
        """Create a ticket scoped to the authenticated vendor."""
        ticket_number = self._generate_ticket_number()
        initial_status = "NEW"
        if payload.status is not None:
            if payload.status not in self._VALID_TICKET_STATUSES:
                raise TicketingServiceError("Invalid ticket status.", status_code=400)
            initial_status = payload.status
        if payload.priority not in self._VALID_TICKET_PRIORITIES:
            raise ValueError(f"Invalid ticket priority: {payload.priority}")
        if payload.category not in self._VALID_TICKET_CATEGORIES:
            raise ValueError(f"Invalid ticket category: {payload.category}")
        link_records = self._resolve_ticket_links(
            vendor_id=current_vendor_user.vendor_id,
            payload=payload,
        )
        first_invoice_id = next(
            (link.entity_id for link in link_records if link.link_type == "INVOICE"),
            payload.linked_invoice_id,
        )
        first_compliance_link = next(
            (link for link in link_records if link.link_type == "COMPLIANCE_DOCUMENT"),
            None,
        )

        validated_attachments = self._validate_attachments(attachments or [])
        actor = _actor_from_vendor_user(current_vendor_user)
        ticket = Ticket(
            vendor_id=current_vendor_user.vendor_id,
            created_by_user_id=current_vendor_user.user_id,
            created_by_user_type=actor.user_type,
            ticket_number=ticket_number,
            category=payload.category,
            priority=payload.priority,
            status=initial_status,
            linked_invoice_id=first_invoice_id,
            linked_compliance_document_id=(
                first_compliance_link.entity_id if first_compliance_link is not None else None
            ),
            linked_compliance_document_version_id=(
                first_compliance_link.entity_version_id
                if first_compliance_link is not None
                else None
            ),
            linked_qb_po_id=self._normalize_optional_string(payload.linked_qb_po_id),
            linked_qb_po_line_id=self._normalize_optional_string(payload.linked_qb_po_line_id),
            subject=payload.subject,
            assigned_to=None,
            source_channel="PORTAL",
        )
        self._db.add(ticket)
        self._db.flush()

        uploaded_files: list[StoredFile] = []
        try:
            self._create_ticket_event(
                ticket=ticket,
                event_type="CREATED",
                actor=actor,
                summary="Ticket created",
                new_value={
                    "status": initial_status,
                    "priority": payload.priority,
                    "category": payload.category,
                    "subject": payload.subject,
                    "linked_invoice_id": str(payload.linked_invoice_id)
                    if payload.linked_invoice_id
                    else None,
                    "linked_compliance_document_id": str(
                        payload.linked_compliance_document_id
                    )
                    if payload.linked_compliance_document_id
                    else None,
                    "linked_compliance_document_version_id": str(
                        payload.linked_compliance_document_version_id
                    )
                    if payload.linked_compliance_document_version_id
                    else None,
                },
            )
            for link in link_records:
                self._db.add(
                    TicketLink(
                        ticket=ticket,
                        vendor_id=current_vendor_user.vendor_id,
                        link_type=link.link_type,
                        entity_id=link.entity_id,
                        entity_version_id=link.entity_version_id,
                        label_snapshot=link.label_snapshot,
                        link_metadata=link.metadata,
                        created_by_user_id=current_vendor_user.user_id,
                    )
                )
            for attachment in validated_attachments:
                stored_file = self._storage_service.upload_ticket_attachment(
                    ticket_id=ticket.ticket_id,
                    file_name=attachment.file_name,
                    content_type=attachment.content_type,
                    file_data=attachment.file_data,
                    message_id=None,
                )
                uploaded_files.append(stored_file)
                self._db.add(
                    self._build_attachment_record(
                        ticket=ticket,
                        message_id=None,
                        actor=actor,
                        sender_type="VENDOR",
                        sender_user_type="VENDOR",
                        attachment=attachment,
                        stored_file=stored_file,
                    )
                )
            self._db.commit()
            self._db.refresh(ticket)
            return ticket
        except StorageServiceError as exc:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise TicketingServiceError(exc.detail, status_code=502) from exc
        except Exception:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise

    def list_vendor_tickets(self, *, vendor_id: UUID) -> list[Ticket]:
        return (
            self._db.query(Ticket)
            .options(
                joinedload(Ticket.vendor),
                joinedload(Ticket.attachments),
                joinedload(Ticket.linked_invoice),
                joinedload(Ticket.linked_compliance_document),
                joinedload(Ticket.linked_compliance_document_version),
                joinedload(Ticket.links),
            )
            .filter(Ticket.vendor_id == vendor_id)
            .order_by(Ticket.created_at.desc())
            .all()
        )

    def get_vendor_ticket_detail(
        self,
        *,
        ticket_id: UUID,
        vendor_id: UUID,
    ) -> TicketDetailResponse:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        if ticket.vendor_id != vendor_id:
            raise TicketingServiceError("Ticket not found.", status_code=404)

        messages = (
            self._db.query(TicketMessage)
            .filter(
                TicketMessage.ticket_id == ticket.ticket_id,
                TicketMessage.is_visible_to_vendor.is_(True),
            )
            .order_by(TicketMessage.created_at.asc())
            .all()
        )
        events = (
            self._db.query(TicketEvent)
            .filter(
                TicketEvent.ticket_id == ticket.ticket_id,
                TicketEvent.event_type.in_(tuple(self._VENDOR_VISIBLE_EVENT_TYPES)),
            )
            .order_by(TicketEvent.created_at.desc())
            .all()
        )
        return self._build_detail(ticket=ticket, messages=messages, events=events)

    def add_vendor_public_reply(
        self,
        *,
        ticket_id: UUID,
        vendor_id: UUID,
        payload: TicketMessageCreateRequest,
        current_vendor_user: VendorUser,
        attachments: list[TicketAttachmentCreate] | None = None,
    ) -> TicketMessage:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        if ticket.vendor_id != vendor_id:
            raise TicketingServiceError("Ticket not found.", status_code=404)
        current_status = self._ticket_status(ticket)
        if current_status == "CLOSED":
            raise TicketingServiceError(
                "This ticket is closed. No further replies can be sent.",
                status_code=400,
            )

        actor = _actor_from_vendor_user(current_vendor_user)
        return self._create_message(
            ticket=ticket,
            actor=actor,
            payload=payload,
            sender_type="VENDOR",
            sender_user_type="VENDOR",
            message_type="PUBLIC_REPLY",
            is_visible_to_vendor=True,
            attachments=attachments or [],
        )

    def vendor_close_ticket(
        self,
        *,
        ticket_id: UUID,
        vendor_id: UUID,
        current_vendor_user: VendorUser,
    ) -> Ticket:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        if ticket.vendor_id != vendor_id:
            raise TicketingServiceError("Ticket not found.", status_code=404)
        actor = _actor_from_vendor_user(current_vendor_user)
        self._close_ticket(
            ticket=ticket,
            actor=actor,
            summary="Ticket closed",
        )
        self._db.commit()
        self._db.refresh(ticket)
        return ticket

    def vendor_reopen_ticket(
        self,
        *,
        ticket_id: UUID,
        vendor_id: UUID,
        current_vendor_user: VendorUser,
    ) -> Ticket:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        if ticket.vendor_id != vendor_id:
            raise TicketingServiceError("Ticket not found.", status_code=404)

        actor = _actor_from_vendor_user(current_vendor_user)
        self._reopen_ticket(
            ticket=ticket,
            actor=actor,
            reopened_status="WAITING_ON_AXIOM",
            summary="Ticket reopened by vendor",
        )
        self._db.commit()
        self._db.refresh(ticket)
        return ticket

    def auto_close_stale_tickets(self) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        stale_tickets = (
            self._db.query(Ticket)
            .options(joinedload(Ticket.vendor))
            .filter(
                Ticket.status.in_(self._AUTO_CLOSE_ELIGIBLE_STATUSES),
            )
            .all()
        )
        system_actor = self._system_actor()
        warning_ticket_ids: list[str] = []
        closed_ticket_ids: list[str] = []
        pending_emails: list[tuple[str, Ticket, list[_VendorTicketRecipient]]] = []
        for ticket in stale_tickets:
            warning_deadline = self._add_business_days(
                ticket.updated_at,
                self.AUTO_CLOSE_WARNING_BUSINESS_DAYS,
            )
            close_deadline = self._add_business_days(ticket.updated_at, self.AUTO_CLOSE_DAYS)

            if now >= close_deadline:
                self._close_ticket(
                    ticket=ticket,
                    actor=system_actor,
                    summary="Ticket auto-closed by system",
                    metadata={"reason": "AUTO_CLOSE"},
                )
                recipients = self._resolve_auto_close_recipients(ticket=ticket)
                self._create_vendor_status_notifications(
                    ticket_id=ticket.ticket_id,
                    recipients=recipients,
                )
                pending_emails.append(("AUTO_CLOSED", ticket, recipients))
                closed_ticket_ids.append(str(ticket.ticket_id))
                continue

            if now < warning_deadline:
                continue

            if self._has_auto_close_warning_since(
                ticket_id=ticket.ticket_id,
                inactive_since=ticket.updated_at,
            ):
                continue

            self._create_ticket_event(
                ticket=ticket,
                event_type="AUTO_CLOSE_WARNING_SENT",
                actor=system_actor,
                summary="Vendor notified about pending auto-close after inactivity",
                new_value={
                    "status": self._ticket_status(ticket),
                    "auto_close_after_days": self.AUTO_CLOSE_GRACE_BUSINESS_DAYS,
                },
                metadata={"reason": "AUTO_CLOSE_WARNING"},
            )
            recipients = self._resolve_auto_close_recipients(ticket=ticket)
            self._create_vendor_status_notifications(
                ticket_id=ticket.ticket_id,
                recipients=recipients,
            )
            pending_emails.append(("AUTO_CLOSE_WARNING", ticket, recipients))
            warning_ticket_ids.append(str(ticket.ticket_id))
        if stale_tickets:
            self._db.commit()
            logger.info(
                "Processed %d stale ticket(s): %d warning(s), %d auto-closed (warning=%d days, close=%d days).",
                len(stale_tickets),
                len(warning_ticket_ids),
                len(closed_ticket_ids),
                self.AUTO_CLOSE_WARNING_BUSINESS_DAYS,
                self.AUTO_CLOSE_DAYS,
            )
            self._send_auto_close_emails(pending_emails=pending_emails)
        return {
            "warning_count": len(warning_ticket_ids),
            "closed_count": len(closed_ticket_ids),
            "warning_ticket_ids": warning_ticket_ids,
            "closed_ticket_ids": closed_ticket_ids,
        }

    def list_internal_tickets(self) -> list[Ticket]:
        return (
            self._db.query(Ticket)
            .options(
                joinedload(Ticket.vendor),
                joinedload(Ticket.attachments),
                joinedload(Ticket.linked_invoice),
                joinedload(Ticket.linked_compliance_document),
                joinedload(Ticket.linked_compliance_document_version),
                joinedload(Ticket.links),
            )
            .order_by(Ticket.created_at.desc())
            .all()
        )

    def get_internal_ticket_detail(self, *, ticket_id: UUID) -> TicketDetailResponse:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        messages = (
            self._db.query(TicketMessage)
            .filter(TicketMessage.ticket_id == ticket.ticket_id)
            .order_by(TicketMessage.created_at.asc())
            .all()
        )
        events = (
            self._db.query(TicketEvent)
            .filter(TicketEvent.ticket_id == ticket.ticket_id)
            .order_by(TicketEvent.created_at.desc())
            .all()
        )
        return self._build_detail(ticket=ticket, messages=messages, events=events)

    def add_internal_public_reply(
        self,
        *,
        ticket_id: UUID,
        payload: TicketMessageCreateRequest,
        current_internal_user: InternalUser,
        attachments: list[TicketAttachmentCreate] | None = None,
    ) -> TicketMessage:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        actor = _actor_from_internal_user(current_internal_user)
        return self._create_message(
            ticket=ticket,
            actor=actor,
            payload=payload,
            sender_type="AXIOM_USER",
            sender_user_type="INTERNAL",
            message_type="PUBLIC_REPLY",
            is_visible_to_vendor=True,
            attachments=attachments or [],
        )

    def add_internal_note(
        self,
        *,
        ticket_id: UUID,
        payload: TicketMessageCreateRequest,
        current_internal_user: InternalUser,
        attachments: list[TicketAttachmentCreate] | None = None,
    ) -> TicketMessage:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        actor = _actor_from_internal_user(current_internal_user)
        return self._create_message(
            ticket=ticket,
            actor=actor,
            payload=payload,
            sender_type="AXIOM_USER",
            sender_user_type="INTERNAL",
            message_type="INTERNAL_NOTE",
            is_visible_to_vendor=False,
            attachments=attachments or [],
        )

    def update_ticket(
        self,
        *,
        ticket_id: UUID,
        payload: TicketUpdateRequest,
        current_internal_user: InternalUser,
    ) -> Ticket:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        actor = _actor_from_internal_user(current_internal_user)
        provided_fields = payload.model_fields_set

        if "status" in provided_fields:
            if payload.status is None:
                raise TicketingServiceError("Status cannot be null.", status_code=400)
            if payload.status not in self._VALID_TICKET_STATUSES:
                raise TicketingServiceError("Invalid ticket status.", status_code=400)
            previous_status = self._ticket_status(ticket)
            if payload.status != previous_status:
                if payload.status == "CLOSED":
                    self._close_ticket(
                        ticket=ticket,
                        actor=actor,
                        summary="Ticket closed",
                    )
                elif previous_status == "CLOSED":
                    self._reopen_ticket(
                        ticket=ticket,
                        actor=actor,
                        reopened_status=payload.status,
                        summary="Ticket reopened by Axiom",
                    )
                else:
                    changed_at = datetime.now(timezone.utc)
                    ticket.status = payload.status
                    ticket.updated_at = changed_at
                    if payload.status == "RESOLVED":
                        ticket.resolved_at = changed_at
                    self._create_ticket_event(
                        ticket=ticket,
                        event_type="STATUS_CHANGED",
                        actor=actor,
                        field_name="status",
                        summary=f"Status changed to {payload.status}",
                        old_value={"status": previous_status},
                        new_value={"status": payload.status},
                    )
        if "priority" in provided_fields:
            if payload.priority is None:
                raise TicketingServiceError("Priority cannot be null.", status_code=400)
            if payload.priority not in self._VALID_TICKET_PRIORITIES:
                raise ValueError(f"Invalid ticket priority: {payload.priority}")
            previous_priority = str(
                ticket.priority.value if hasattr(ticket.priority, "value") else ticket.priority
            )
            if payload.priority != previous_priority:
                ticket.priority = payload.priority
                self._create_ticket_event(
                    ticket=ticket,
                    event_type="PRIORITY_CHANGED",
                    actor=actor,
                    field_name="priority",
                    summary=f"Priority changed to {payload.priority}",
                    old_value={"priority": previous_priority},
                    new_value={"priority": payload.priority},
                )
        if "category" in provided_fields:
            if payload.category is None:
                raise TicketingServiceError("Category cannot be null.", status_code=400)
            if payload.category not in self._VALID_TICKET_CATEGORIES:
                raise ValueError(f"Invalid ticket category: {payload.category}")
            ticket.category = payload.category
        if "assigned_to" in provided_fields:
            previous_assignee = ticket.assigned_to
            ticket.assigned_to = payload.assigned_to
            ticket.assigned_to_internal_user_id = payload.assigned_to
            if payload.assigned_to != previous_assignee:
                self._create_ticket_event(
                    ticket=ticket,
                    event_type="ASSIGNED",
                    actor=actor,
                    field_name="assigned_to",
                    summary="Ticket assignment updated",
                    old_value={
                        "assigned_to": str(previous_assignee) if previous_assignee else None
                    },
                    new_value={
                        "assigned_to": str(payload.assigned_to) if payload.assigned_to else None
                    },
                )

        self._db.add(ticket)
        self._db.commit()
        self._db.refresh(ticket)
        return ticket

    def _create_message(
        self,
        *,
        ticket: Ticket,
        actor: _ActorContext,
        payload: TicketMessageCreateRequest,
        sender_type: str,
        sender_user_type: str,
        message_type: str,
        is_visible_to_vendor: bool,
        attachments: list[TicketAttachmentCreate],
    ) -> TicketMessage:
        validated_attachments = self._validate_attachments(attachments)
        event_type = "REPLIED" if message_type == "PUBLIC_REPLY" else "INTERNAL_NOTE_ADDED"
        message = TicketMessage(
            ticket_id=ticket.ticket_id,
            sender_type=sender_type,
            sender_user_id=actor.user_id,
            sender_display_name=actor.display_name,
            message_text=payload.message_text,
            sender_user_type=sender_user_type,
            message_type=message_type,
            is_visible_to_vendor=is_visible_to_vendor,
        )
        self._db.add(message)
        self._db.flush()

        uploaded_files: list[StoredFile] = []
        try:
            for attachment in validated_attachments:
                stored_file = self._storage_service.upload_ticket_attachment(
                    ticket_id=ticket.ticket_id,
                    file_name=attachment.file_name,
                    content_type=attachment.content_type,
                    file_data=attachment.file_data,
                    message_id=message.message_id,
                )
                uploaded_files.append(stored_file)
                self._db.add(
                    self._build_attachment_record(
                        ticket=ticket,
                        message_id=message.message_id,
                        actor=actor,
                        sender_type=sender_type,
                        sender_user_type=sender_user_type,
                        attachment=attachment,
                        stored_file=stored_file,
                    )
                )

            current_status = self._ticket_status(ticket)
            next_status = current_status
            if current_status not in self._TERMINAL_STATUSES:
                if sender_type == "AXIOM_USER" and message_type == "PUBLIC_REPLY":
                    next_status = "WAITING_ON_VENDOR"
                elif sender_type == "VENDOR":
                    next_status = "WAITING_ON_AXIOM"

            now = datetime.now(timezone.utc)
            ticket.last_message_at = now
            ticket.last_message_by_user_type = sender_user_type
            ticket.updated_at = now
            if (
                sender_type == "AXIOM_USER"
                and message_type == "PUBLIC_REPLY"
                and ticket.first_response_at is None
            ):
                ticket.first_response_at = now

            if next_status != current_status:
                ticket.status = next_status
                self._create_ticket_event(
                    ticket=ticket,
                    event_type="STATUS_CHANGED",
                    actor=actor,
                    field_name="status",
                    summary=f"Status changed to {next_status}",
                    old_value={"status": current_status},
                    new_value={"status": next_status},
                )

            self._create_ticket_event(
                ticket=ticket,
                event_type=event_type,
                actor=actor,
                summary="Public reply added" if event_type == "REPLIED" else "Internal note added",
                new_value={
                    "message_id": str(message.message_id),
                    "message_type": message_type,
                },
            )

            self._db.commit()
            self._db.refresh(message)
            return message
        except StorageServiceError as exc:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise TicketingServiceError(exc.detail, status_code=502) from exc
        except Exception:
            self._db.rollback()
            self._cleanup_uploaded_files(uploaded_files)
            raise

    def _get_ticket_or_404(self, *, ticket_id: UUID) -> Ticket:
        ticket = (
            self._db.query(Ticket)
            .options(
                joinedload(Ticket.vendor),
                joinedload(Ticket.linked_invoice),
                joinedload(Ticket.linked_compliance_document),
                joinedload(Ticket.linked_compliance_document_version),
                joinedload(Ticket.links),
            )
            .filter(Ticket.ticket_id == ticket_id)
            .first()
        )
        if ticket is None:
            raise TicketingServiceError("Ticket not found.", status_code=404)
        return ticket

    def _build_detail(
        self,
        *,
        ticket: Ticket,
        messages: list[TicketMessage],
        events: list[TicketEvent],
    ) -> TicketDetailResponse:
        ticket_data = TicketListItem.model_validate(ticket, from_attributes=True).model_dump()
        ticket_data["links"] = self._build_ticket_links(ticket=ticket)
        ticket_data["attachments"] = [
            TicketAttachmentResponse.model_validate(attachment, from_attributes=True)
            for attachment in ticket.attachments
            if attachment.message_id is None
        ]
        attachments_by_message: dict[UUID, list[TicketAttachmentResponse]] = {}
        for attachment in ticket.attachments:
            if attachment.message_id is None:
                continue
            attachments_by_message.setdefault(attachment.message_id, []).append(
                TicketAttachmentResponse.model_validate(attachment, from_attributes=True)
            )
        ticket_data["messages"] = [
            TicketMessageResponse.model_validate(
                {
                    **TicketMessageResponse.model_validate(
                        message, from_attributes=True
                    ).model_dump(),
                    "attachments": attachments_by_message.get(message.message_id, []),
                }
            )
            for message in messages
        ]
        ticket_data["lifecycle_summary"] = TicketLifecycleSummary(
            created_at=ticket.created_at,
            updated_at=ticket.updated_at,
            status=self._ticket_status(ticket),
            last_updated_at=ticket.last_message_at or ticket.updated_at,
            closed_at=ticket.closed_at,
            reopened_at=ticket.reopened_at,
            resolved_at=ticket.resolved_at,
            closed_by=self._build_actor_summary(
                user_id=ticket.closed_by_user_id,
                user_type=ticket.closed_by_user_type,
            ),
            reopened_by=self._build_actor_summary(
                user_id=ticket.reopened_by_user_id,
                user_type=ticket.reopened_by_user_type,
            ),
        )
        ticket_data["events"] = [
            TicketEventResponse.model_validate(event, from_attributes=True)
            for event in events
        ]
        return TicketDetailResponse.model_validate(ticket_data)

    def _generate_ticket_number(self) -> str:
        """Generate AX-T-###### ticket number with a transaction-safe lock on Postgres."""
        self._db.execute(text("SELECT pg_advisory_xact_lock(:lock_key)"), {"lock_key": 830001})
        latest_number = (
            self._db.execute(
                text(
                    "SELECT ticket_number "
                    "FROM tickets "
                    "WHERE ticket_number LIKE 'AX-T-%' "
                    "ORDER BY ticket_number DESC "
                    "LIMIT 1"
                )
            )
            .scalar_one_or_none()
        )
        if latest_number is None:
            next_index = 1
        else:
            try:
                next_index = int(str(latest_number).split("-")[-1]) + 1
            except (TypeError, ValueError):
                next_index = 1
        return f"AX-T-{next_index:06d}"

    @staticmethod
    def _normalize_optional_string(value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        return normalized or None

    @staticmethod
    def _ticket_status(ticket: Ticket) -> str:
        return str(ticket.status.value if hasattr(ticket.status, "value") else ticket.status)

    def _resolve_ticket_links(
        self,
        *,
        vendor_id: UUID,
        payload: TicketCreateRequest,
    ) -> list[_TicketLinkCreate]:
        links: list[_TicketLinkCreate] = []
        seen: set[tuple[str, UUID, UUID | None]] = set()

        invoice_ids = list(payload.linked_invoice_ids)
        if payload.linked_invoice_id is not None:
            invoice_ids.insert(0, payload.linked_invoice_id)
        for invoice_id in invoice_ids:
            link = self._resolve_invoice_link(vendor_id=vendor_id, invoice_id=invoice_id)
            key = (link.link_type, link.entity_id, link.entity_version_id)
            if key not in seen:
                links.append(link)
                seen.add(key)

        compliance_links = list(payload.linked_compliance_documents)
        if payload.linked_compliance_document_id is not None:
            compliance_links.insert(
                0,
                TicketComplianceDocumentLinkRequest(
                    document_id=payload.linked_compliance_document_id,
                    version_id=payload.linked_compliance_document_version_id,
                ),
            )
        elif payload.linked_compliance_document_version_id is not None:
            raise TicketingServiceError(
                "Compliance document is required when linking a document version.",
                status_code=400,
            )

        for compliance_link in compliance_links:
            link = self._resolve_compliance_document_link(
                vendor_id=vendor_id,
                document_id=compliance_link.document_id,
                version_id=compliance_link.version_id,
            )
            key = (link.link_type, link.entity_id, link.entity_version_id)
            if key not in seen:
                links.append(link)
                seen.add(key)

        return links

    def _resolve_invoice_link(self, *, vendor_id: UUID, invoice_id: UUID) -> _TicketLinkCreate:
        invoice = (
            self._db.query(VendorInvoice)
            .filter(
                VendorInvoice.invoice_id == invoice_id,
                VendorInvoice.vendor_id == vendor_id,
            )
            .first()
        )
        if invoice is None:
            raise TicketingServiceError("Invoice not found.", status_code=404)
        return _TicketLinkCreate(
            link_type="INVOICE",
            entity_id=invoice.invoice_id,
            entity_version_id=None,
            label_snapshot=invoice.vendor_invoice_number,
            metadata={"status": str(invoice.status.value if hasattr(invoice.status, "value") else invoice.status)},
        )

    def _resolve_compliance_document_link(
        self,
        *,
        vendor_id: UUID,
        document_id: UUID,
        version_id: UUID | None,
    ) -> _TicketLinkCreate:
        document = (
            self._db.query(VendorComplianceDocument)
            .filter(
                VendorComplianceDocument.document_id == document_id,
                VendorComplianceDocument.vendor_id == vendor_id,
            )
            .first()
        )
        if document is None:
            raise TicketingServiceError("Compliance document not found.", status_code=404)

        version: VendorComplianceDocumentVersion | None = None
        if version_id is None:
            version_id = document.pending_version_id or document.active_version_id
        if version_id is not None:
            version = (
                self._db.query(VendorComplianceDocumentVersion)
                .filter(
                    VendorComplianceDocumentVersion.version_id == version_id,
                    VendorComplianceDocumentVersion.document_id == document_id,
                    VendorComplianceDocumentVersion.vendor_id == vendor_id,
                )
                .first()
            )
            if version is None:
                raise TicketingServiceError(
                    "Compliance document version not found.",
                    status_code=404,
                )

        return _TicketLinkCreate(
            link_type="COMPLIANCE_DOCUMENT",
            entity_id=document.document_id,
            entity_version_id=version.version_id if version is not None else None,
            label_snapshot=document.label,
            metadata={
                "document_type": document.document_type,
                "status": str(
                    document.status.value if hasattr(document.status, "value") else document.status
                ),
                "version_no": version.version_no if version is not None else None,
                "version_status": str(
                    version.status.value if hasattr(version.status, "value") else version.status
                )
                if version is not None
                else None,
            },
        )

    @staticmethod
    def _build_ticket_links(*, ticket: Ticket) -> list[dict[str, Any]]:
        return [
            {
                "ticket_link_id": link.ticket_link_id,
                "link_type": link.link_type,
                "entity_id": link.entity_id,
                "entity_version_id": link.entity_version_id,
                "label": link.label_snapshot,
                "version_label": (
                    f"v{link.link_metadata.get('version_no')}"
                    if link.link_metadata.get("version_no") is not None
                    else None
                ),
                "metadata": link.link_metadata or {},
                "created_at": link.created_at,
            }
            for link in ticket.links
        ]

    def get_vendor_attachment(
        self,
        *,
        ticket_id: UUID,
        attachment_id: UUID,
        vendor_id: UUID,
    ) -> TicketAttachment:
        ticket = self._get_ticket_or_404(ticket_id=ticket_id)
        if ticket.vendor_id != vendor_id:
            raise TicketingServiceError("Ticket not found.", status_code=404)
        attachment = self._get_attachment_or_404(
            ticket_id=ticket_id,
            attachment_id=attachment_id,
        )
        if attachment.message_id is not None:
            message = (
                self._db.query(TicketMessage)
                .filter(TicketMessage.message_id == attachment.message_id)
                .first()
            )
            if message is None or not message.is_visible_to_vendor:
                raise TicketingServiceError("Attachment not found.", status_code=404)
        return attachment

    def get_internal_attachment(
        self,
        *,
        ticket_id: UUID,
        attachment_id: UUID,
    ) -> TicketAttachment:
        self._get_ticket_or_404(ticket_id=ticket_id)
        return self._get_attachment_or_404(ticket_id=ticket_id, attachment_id=attachment_id)

    def _get_attachment_or_404(
        self,
        *,
        ticket_id: UUID,
        attachment_id: UUID,
    ) -> TicketAttachment:
        attachment = (
            self._db.query(TicketAttachment)
            .filter(
                TicketAttachment.ticket_id == ticket_id,
                TicketAttachment.attachment_id == attachment_id,
            )
            .first()
        )
        if attachment is None:
            raise TicketingServiceError("Attachment not found.", status_code=404)
        return attachment

    def read_attachment_bytes(self, *, attachment: TicketAttachment) -> bytes:
        if attachment.storage_path and attachment.bucket_name:
            try:
                return self._storage_service.download_attachment(
                    bucket_name=attachment.bucket_name,
                    storage_path=attachment.storage_path,
                )
            except StorageServiceError as exc:
                raise TicketingServiceError(exc.detail, status_code=502) from exc

        raise TicketingServiceError("Attachment file is unavailable.", status_code=404)

    def _validate_attachments(
        self,
        attachments: list[TicketAttachmentCreate],
    ) -> list[TicketAttachmentCreate]:
        if len(attachments) > self._MAX_ATTACHMENTS:
            raise TicketingServiceError(
                f"Upload up to {self._MAX_ATTACHMENTS} files per ticket.",
                status_code=400,
            )

        validated: list[TicketAttachmentCreate] = []
        for attachment in attachments:
            file_name = attachment.file_name.strip()
            if file_name == "":
                raise TicketingServiceError("Attachment file name is required.", status_code=400)
            if attachment.file_size <= 0:
                raise TicketingServiceError(
                    f"{file_name} is empty. Please upload a valid file.",
                    status_code=400,
                )
            if attachment.file_size > self._MAX_ATTACHMENT_BYTES:
                raise TicketingServiceError(
                    f"{file_name} exceeds the 6 MB upload limit.",
                    status_code=400,
                )
            validated.append(
                TicketAttachmentCreate(
                    file_name=file_name,
                    content_type=attachment.content_type or "application/octet-stream",
                    file_size=attachment.file_size,
                    file_data=attachment.file_data,
                )
            )
        return validated

    def _cleanup_uploaded_files(self, uploaded_files: list[StoredFile]) -> None:
        for stored_file in uploaded_files:
            self._storage_service.delete_attachment(
                bucket_name=stored_file.bucket_name,
                storage_path=stored_file.storage_path,
            )

    def _build_attachment_record(
        self,
        *,
        ticket: Ticket,
        message_id: UUID | None,
        actor: _ActorContext,
        sender_type: str,
        sender_user_type: str,
        attachment: TicketAttachmentCreate,
        stored_file: StoredFile,
    ) -> TicketAttachment:
        uploaded_by_type = self._map_attachment_uploader_type(sender_type)
        return TicketAttachment(
            ticket=ticket,
            message_id=message_id,
            uploaded_by_type=uploaded_by_type,
            uploaded_by_user_id=actor.user_id,
            file_name=attachment.file_name,
            content_type=stored_file.content_type,
            storage_url=stored_file.storage_url,
            uploaded_by_user_type=sender_user_type,
            file_size_bytes=attachment.file_size,
            storage_provider=stored_file.storage_provider,
            bucket_name=stored_file.bucket_name,
            storage_path=stored_file.storage_path,
        )

    @staticmethod
    def _map_attachment_uploader_type(sender_type: str) -> AttachmentUploaderType:
        if sender_type == "VENDOR":
            return AttachmentUploaderType.VENDOR
        return AttachmentUploaderType.AXIOM

    @staticmethod
    def _system_actor() -> _ActorContext:
        return _ActorContext(user_id=None, user_type="SYSTEM", display_name="System")

    def _build_actor_summary(
        self,
        *,
        user_id: UUID | None,
        user_type: str | None,
    ) -> TicketActorSummary | None:
        if user_type is None:
            return None
        return TicketActorSummary(
            user_id=user_id,
            user_type=user_type,
            display_name=self._resolve_actor_display_name(user_id=user_id, user_type=user_type),
        )

    def _resolve_actor_display_name(
        self,
        *,
        user_id: UUID | None,
        user_type: str | None,
    ) -> str | None:
        if user_type == "SYSTEM":
            return "System"
        if user_id is None or user_type is None:
            return None
        if user_type == "INTERNAL":
            return (
                self._db.query(InternalUser.full_name)
                .filter(InternalUser.internal_user_id == user_id)
                .scalar()
            )
        if user_type == "VENDOR":
            return (
                self._db.query(VendorUser.full_name)
                .filter(VendorUser.user_id == user_id)
                .scalar()
            )
        return None

    def _create_ticket_event(
        self,
        *,
        ticket: Ticket,
        event_type: str,
        actor: _ActorContext,
        summary: str,
        old_value: Any = None,
        new_value: Any = None,
        field_name: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        self._db.add(
            TicketEvent(
                ticket_id=ticket.ticket_id,
                event_type=event_type,
                actor_user_type=actor.user_type,
                actor_user_id=actor.user_id,
                actor_display_name=actor.display_name,
                field_name=field_name,
                summary=summary,
                old_value=old_value,
                new_value=new_value,
                event_metadata=metadata or {},
            )
        )

    def _close_ticket(
        self,
        *,
        ticket: Ticket,
        actor: _ActorContext,
        summary: str,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        previous_status = self._ticket_status(ticket)
        if previous_status == "CLOSED":
            raise TicketingServiceError("Ticket is already closed.", status_code=400)

        closed_at = datetime.now(timezone.utc)
        ticket.status = "CLOSED"
        ticket.closed_at = closed_at
        ticket.closed_by_user_id = actor.user_id
        ticket.closed_by_user_type = actor.user_type
        ticket.updated_at = closed_at
        self._create_ticket_event(
            ticket=ticket,
            event_type="STATUS_CHANGED",
            actor=actor,
            field_name="status",
            summary="Status changed to CLOSED",
            old_value={"status": previous_status},
            new_value={"status": "CLOSED"},
            metadata=metadata,
        )
        self._create_ticket_event(
            ticket=ticket,
            event_type="CLOSED",
            actor=actor,
            summary=summary,
            old_value={"status": previous_status},
            new_value={"status": "CLOSED", "closed_at": closed_at.isoformat()},
            metadata=metadata,
        )

    def _reopen_ticket(
        self,
        *,
        ticket: Ticket,
        actor: _ActorContext,
        reopened_status: str,
        summary: str,
    ) -> None:
        previous_status = self._ticket_status(ticket)
        if previous_status != "CLOSED":
            raise TicketingServiceError("Only closed tickets can be reopened.", status_code=400)
        if reopened_status not in self._VALID_TICKET_STATUSES or reopened_status == "CLOSED":
            raise TicketingServiceError("Invalid reopen status.", status_code=400)

        reopened_at = datetime.now(timezone.utc)
        ticket.status = reopened_status
        ticket.reopened_at = reopened_at
        ticket.reopened_by_user_id = actor.user_id
        ticket.reopened_by_user_type = actor.user_type
        ticket.reopened_count = int(ticket.reopened_count or 0) + 1
        ticket.updated_at = reopened_at
        self._create_ticket_event(
            ticket=ticket,
            event_type="REOPENED",
            actor=actor,
            summary=summary,
            old_value={"status": previous_status},
            new_value={"status": reopened_status, "reopened_at": reopened_at.isoformat()},
        )
        self._create_ticket_event(
            ticket=ticket,
            event_type="STATUS_CHANGED",
            actor=actor,
            field_name="status",
            summary=f"Status changed to {reopened_status}",
            old_value={"status": previous_status},
            new_value={"status": reopened_status},
        )

    @staticmethod
    def _add_business_days(started_at: datetime, business_days: int) -> datetime:
        deadline = started_at
        added_days = 0
        while added_days < business_days:
            deadline += timedelta(days=1)
            if deadline.weekday() < 5:
                added_days += 1
        return deadline

    def _resolve_auto_close_recipients(self, *, ticket: Ticket) -> list[_VendorTicketRecipient]:
        recipients: list[_VendorTicketRecipient] = []
        seen_emails: set[str] = set()

        def add_recipient(
            *,
            user_id: UUID | None,
            email: str | None,
            name: str | None,
        ) -> None:
            normalized_email = (email or "").strip().lower()
            if not normalized_email or normalized_email in seen_emails:
                return
            seen_emails.add(normalized_email)
            recipients.append(
                _VendorTicketRecipient(
                    user_id=user_id,
                    email=normalized_email,
                    name=(name or ticket.vendor_name or "Vendor team").strip(),
                )
            )

        creator = None
        if ticket.created_by_user_id is not None:
            creator = (
                self._db.query(VendorUser)
                .filter(
                    VendorUser.user_id == ticket.created_by_user_id,
                    VendorUser.is_active.is_(True),
                )
                .first()
            )
        if creator is not None:
            add_recipient(
                user_id=creator.user_id,
                email=creator.email,
                name=creator.full_name,
            )

        admins = (
            self._db.query(VendorUser)
            .filter(
                VendorUser.vendor_id == ticket.vendor_id,
                VendorUser.is_active.is_(True),
                VendorUser.role == VendorUserRole.VENDOR_ADMIN,
            )
            .all()
        )
        for admin in admins:
            add_recipient(
                user_id=admin.user_id,
                email=admin.email,
                name=admin.full_name,
            )

        if not recipients and ticket.vendor is not None:
            add_recipient(
                user_id=None,
                email=ticket.vendor.qb_primary_email,
                name=ticket.vendor.vendor_name,
            )

        return recipients

    def _create_vendor_status_notifications(
        self,
        *,
        ticket_id: UUID,
        recipients: list[_VendorTicketRecipient],
    ) -> None:
        for recipient in recipients:
            if recipient.user_id is None:
                continue
            self._db.execute(
                text(
                    """
                    INSERT INTO notifications
                        (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                    VALUES
                        (:notification_type, 'ticket', :entity_id, 'VENDOR', :user_id, false)
                    """
                ),
                {
                    "notification_type": "TICKET_STATUS_CHANGED",
                    "entity_id": str(ticket_id),
                    "user_id": str(recipient.user_id),
                },
            )

    def _send_auto_close_emails(
        self,
        *,
        pending_emails: list[tuple[str, Ticket, list[_VendorTicketRecipient]]],
    ) -> None:
        if self._email_sender is None:
            return

        for notification_kind, ticket, recipients in pending_emails:
            for recipient in recipients:
                try:
                    self._email_sender.send_vendor_ticket_status_email(
                        VendorTicketStatusEmailMessage(
                            recipient_email=recipient.email,
                            recipient_name=recipient.name,
                            ticket_number=ticket.ticket_number,
                            ticket_subject=ticket.subject,
                            notification_kind=notification_kind,
                            from_address=self._email_sender._settings.password_reset_email_from_address,
                            from_name=self._email_sender._settings.password_reset_email_from_name,
                        )
                    )
                except EmailDeliveryError:
                    logger.exception(
                        "Failed to send vendor ticket status email for ticket %s to %s.",
                        ticket.ticket_id,
                        recipient.email,
                    )

    def _has_auto_close_warning_since(
        self,
        *,
        ticket_id: UUID,
        inactive_since: datetime,
    ) -> bool:
        return (
            self._db.query(TicketEvent)
            .filter(
                TicketEvent.ticket_id == ticket_id,
                TicketEvent.event_type == "AUTO_CLOSE_WARNING_SENT",
                TicketEvent.created_at >= inactive_since,
            )
            .first()
            is not None
        )

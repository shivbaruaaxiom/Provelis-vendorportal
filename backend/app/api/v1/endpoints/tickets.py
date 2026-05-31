from __future__ import annotations

import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.dependencies import (
    get_current_internal_user,
    get_current_vendor_user,
    get_ticketing_service,
)
from app.db.session import get_db_session
from app.models.internal_user import InternalUser
from app.models.ticket import Ticket
from app.models.vendor_user import VendorUser
from app.schemas.tickets import (
    TicketCreateRequest,
    TicketDetailResponse,
    TicketListItem,
    TicketMessageCreateRequest,
    TicketMessageResponse,
    TicketUpdateRequest,
)
from app.services.ticketing import (
    TicketAttachmentCreate,
    TicketingService,
    TicketingServiceError,
)
from app.services.ws_manager import ws_manager

router = APIRouter()

TICKET_REPLY_NOTIFICATION_TYPE = "TICKET_REPLY"
TICKET_STATUS_NOTIFICATION_TYPE = "TICKET_STATUS_CHANGED"


def _raise_http_for_ticketing_error(exc: TicketingServiceError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


async def _broadcast_internal_ticket_event(
    event_type: str,
    *,
    ticket_id: UUID,
    sender_display_name: str,
) -> None:
    await ws_manager.broadcast(
        "internal",
        {
            "type": event_type,
            "ticket_id": str(ticket_id),
            "sender_display_name": sender_display_name,
        },
    )


async def _broadcast_vendor_ticket_event(
    vendor_id: UUID,
    event_type: str,
    *,
    ticket_id: UUID,
    sender_display_name: str,
) -> None:
    await ws_manager.broadcast(
        f"vendor:{vendor_id}",
        {
            "type": event_type,
            "ticket_id": str(ticket_id),
            "sender_display_name": sender_display_name,
        },
    )


def _create_axiom_ticket_notifications(
    db: Session,
    *,
    ticket_id: UUID,
    notification_type: str,
) -> None:
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                SELECT
                    :notification_type, 'ticket', :entity_id, 'AXIOM', internal_user_id, false
                FROM internal_users
                WHERE is_active = true
                """
            ),
            {
                "notification_type": notification_type,
                "entity_id": str(ticket_id),
            },
        )
        db.commit()
    except Exception:
        db.rollback()


def _create_vendor_ticket_notification(
    db: Session,
    *,
    ticket_id: UUID,
    vendor_user_id: UUID | None,
    notification_type: str,
) -> None:
    if vendor_user_id is None:
        return
    try:
        db.execute(
            text(
                """
                INSERT INTO notifications
                    (notification_type, entity_type, entity_id, user_type, user_id, is_read)
                VALUES
                    (:notification_type, 'ticket', :entity_id, 'VENDOR', :user_id, false)
                """
            ),
            {
                "notification_type": notification_type,
                "entity_id": str(ticket_id),
                "user_id": str(vendor_user_id),
            },
        )
        db.commit()
    except Exception:
        db.rollback()


async def _parse_ticket_create_request(
    request: Request,
) -> tuple[TicketCreateRequest, list[TicketAttachmentCreate]]:
    content_type = request.headers.get("content-type", "").lower()
    if "multipart/form-data" in content_type:
        form = await request.form()
        linked_invoice_ids = [
            str(value)
            for value in form.getlist("linked_invoice_ids")
            if str(value).strip()
        ]
        legacy_invoice_id = form.get("linked_invoice_id")
        if legacy_invoice_id and str(legacy_invoice_id).strip():
            linked_invoice_ids.insert(0, str(legacy_invoice_id))

        linked_compliance_documents = _parse_linked_compliance_documents_form(
            form.get("linked_compliance_documents")
        )
        legacy_document_id = form.get("linked_compliance_document_id")
        if legacy_document_id and str(legacy_document_id).strip():
            linked_compliance_documents.insert(
                0,
                {
                    "document_id": str(legacy_document_id),
                    "version_id": str(form.get("linked_compliance_document_version_id") or "")
                    or None,
                },
            )
        payload = TicketCreateRequest(
            category=str(form.get("category", "")),
            priority=str(form.get("priority", "")),
            subject=str(form.get("subject", "")),
            linked_invoice_id=form.get("linked_invoice_id"),
            linked_invoice_ids=linked_invoice_ids,
            linked_compliance_document_id=form.get("linked_compliance_document_id"),
            linked_compliance_document_version_id=form.get(
                "linked_compliance_document_version_id"
            ),
            linked_compliance_documents=linked_compliance_documents,
            linked_qb_po_id=form.get("linked_qb_po_id"),
            linked_qb_po_line_id=form.get("linked_qb_po_line_id"),
        )
        attachments: list[TicketAttachmentCreate] = []
        for value in form.getlist("attachments"):
            if not hasattr(value, "read"):
                continue
            file_data = await value.read()
            attachments.append(
                TicketAttachmentCreate(
                    file_name=getattr(value, "filename", None) or "attachment",
                    content_type=getattr(value, "content_type", None)
                    or "application/octet-stream",
                    file_size=len(file_data),
                    file_data=file_data,
                )
            )
        return payload, attachments

    try:
        payload_data = await request.json()
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid request payload.",
        ) from exc
    return TicketCreateRequest.model_validate(payload_data), []


def _parse_linked_compliance_documents_form(value: object) -> list[dict[str, str | None]]:
    if value is None or str(value).strip() == "":
        return []
    try:
        payload = json.loads(str(value))
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid linked compliance documents payload.",
        ) from exc
    if not isinstance(payload, list):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Linked compliance documents must be a list.",
        )
    links: list[dict[str, str | None]] = []
    for item in payload:
        if not isinstance(item, dict) or not item.get("document_id"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Each linked compliance document requires a document_id.",
            )
        links.append(
            {
                "document_id": str(item["document_id"]),
                "version_id": str(item.get("version_id") or "") or None,
            }
        )
    return links


async def _parse_ticket_message_request(
    request: Request,
) -> tuple[TicketMessageCreateRequest, list[TicketAttachmentCreate]]:
    content_type = request.headers.get("content-type", "").lower()
    if "multipart/form-data" in content_type:
        form = await request.form()
        payload = TicketMessageCreateRequest(
            message_text=str(form.get("message_text", "")),
        )
        attachments: list[TicketAttachmentCreate] = []
        for value in form.getlist("attachments"):
            if not hasattr(value, "read"):
                continue
            file_data = await value.read()
            attachments.append(
                TicketAttachmentCreate(
                    file_name=getattr(value, "filename", None) or "attachment",
                    content_type=getattr(value, "content_type", None)
                    or "application/octet-stream",
                    file_size=len(file_data),
                    file_data=file_data,
                )
            )
        return payload, attachments

    try:
        payload_data = await request.json()
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid request payload.",
        ) from exc
    return TicketMessageCreateRequest.model_validate(payload_data), []


@router.post(
    "/vendor/tickets",
    response_model=TicketDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_vendor_ticket(
    request: Request,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
    db: Session = Depends(get_db_session),
) -> TicketDetailResponse:
    try:
        payload, attachments = await _parse_ticket_create_request(request)
        ticket = ticketing_service.create_vendor_ticket(
            current_vendor_user=current_vendor_user,
            payload=payload,
            attachments=attachments,
        )
        await _broadcast_internal_ticket_event(
            "NEW_TICKET_CREATED",
            ticket_id=ticket.ticket_id,
            sender_display_name=current_vendor_user.full_name or "Vendor",
        )
        _create_axiom_ticket_notifications(
            db,
            ticket_id=ticket.ticket_id,
            notification_type=TICKET_STATUS_NOTIFICATION_TYPE,
        )
        return ticketing_service.get_vendor_ticket_detail(
            ticket_id=ticket.ticket_id,
            vendor_id=current_vendor_user.vendor_id,
        )
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/vendor/tickets/{ticket_id}/attachments/{attachment_id}")
def download_vendor_ticket_attachment(
    ticket_id: UUID,
    attachment_id: UUID,
    download: int = 0,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> Response:
    try:
        attachment = ticketing_service.get_vendor_attachment(
            ticket_id=ticket_id,
            attachment_id=attachment_id,
            vendor_id=current_vendor_user.vendor_id,
        )
        attachment_bytes = ticketing_service.read_attachment_bytes(attachment=attachment)
        if download:
            disposition = f'attachment; filename="{attachment.file_name}"'
        else:
            disposition = f'inline; filename="{attachment.file_name}"'
        headers = {"Content-Disposition": disposition}
        return Response(
            content=attachment_bytes,
            media_type=attachment.content_type,
            headers=headers,
        )
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.get("/vendor/tickets", response_model=list[TicketListItem])
def list_vendor_tickets(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> list[TicketListItem]:
    tickets = ticketing_service.list_vendor_tickets(vendor_id=current_vendor_user.vendor_id)
    result = []
    for ticket in tickets:
        item = TicketListItem.model_validate(ticket, from_attributes=True)
        item.attachment_count = len(ticket.attachments)
        result.append(item)
    return result


@router.get("/vendor/tickets/unread-count")
def vendor_ticket_unread_count(
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    db: Session = Depends(get_db_session),
) -> dict:
    """Return the number of open tickets waiting on vendor response."""
    count = (
        db.query(Ticket)
        .filter(
            Ticket.vendor_id == current_vendor_user.vendor_id,
            Ticket.status.in_(["NEW", "WAITING_ON_VENDOR"]),
        )
        .count()
    )
    return {"unread_count": count}


@router.get("/vendor/tickets/{ticket_id}", response_model=TicketDetailResponse)
def get_vendor_ticket_detail(
    ticket_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> TicketDetailResponse:
    try:
        return ticketing_service.get_vendor_ticket_detail(
            ticket_id=ticket_id,
            vendor_id=current_vendor_user.vendor_id,
        )
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.post(
    "/vendor/tickets/{ticket_id}/messages",
    response_model=TicketMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_vendor_ticket_message(
    ticket_id: UUID,
    request: Request,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
    db: Session = Depends(get_db_session),
) -> TicketMessageResponse:
    try:
        payload, attachments = await _parse_ticket_message_request(request)
        message = ticketing_service.add_vendor_public_reply(
            ticket_id=ticket_id,
            vendor_id=current_vendor_user.vendor_id,
            payload=payload,
            current_vendor_user=current_vendor_user,
            attachments=attachments,
        )
        # Notify all connected Axiom users in real time and persist per-user notification records.
        ticket = db.query(Ticket).filter(Ticket.ticket_id == ticket_id).first()
        if ticket is not None:
            await _broadcast_internal_ticket_event(
                "NEW_VENDOR_MESSAGE",
                ticket_id=ticket_id,
                sender_display_name=current_vendor_user.full_name or "Vendor",
            )
            _create_axiom_ticket_notifications(
                db,
                ticket_id=ticket_id,
                notification_type=TICKET_REPLY_NOTIFICATION_TYPE,
            )
        return TicketMessageResponse.model_validate(message, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.post(
    "/vendor/tickets/{ticket_id}/close",
    response_model=TicketListItem,
)
def vendor_close_ticket(
    ticket_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> TicketListItem:
    try:
        ticket = ticketing_service.vendor_close_ticket(
            ticket_id=ticket_id,
            vendor_id=current_vendor_user.vendor_id,
            current_vendor_user=current_vendor_user,
        )
        return TicketListItem.model_validate(ticket, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.post(
    "/vendor/tickets/{ticket_id}/reopen",
    response_model=TicketListItem,
)
async def vendor_reopen_ticket(
    ticket_id: UUID,
    current_vendor_user: VendorUser = Depends(get_current_vendor_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
    db: Session = Depends(get_db_session),
) -> TicketListItem:
    try:
        ticket = ticketing_service.vendor_reopen_ticket(
            ticket_id=ticket_id,
            vendor_id=current_vendor_user.vendor_id,
            current_vendor_user=current_vendor_user,
        )
        await _broadcast_internal_ticket_event(
            "TICKET_REOPENED",
            ticket_id=ticket.ticket_id,
            sender_display_name=current_vendor_user.full_name or "Vendor",
        )
        _create_axiom_ticket_notifications(
            db,
            ticket_id=ticket.ticket_id,
            notification_type=TICKET_STATUS_NOTIFICATION_TYPE,
        )
        return TicketListItem.model_validate(ticket, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.get("/axiom/tickets", response_model=list[TicketListItem])
def list_internal_tickets(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> list[TicketListItem]:
    tickets = ticketing_service.list_internal_tickets()
    result = []
    for ticket in tickets:
        item = TicketListItem.model_validate(ticket, from_attributes=True)
        item.attachment_count = len(ticket.attachments)
        result.append(item)
    return result


@router.get("/axiom/tickets/{ticket_id}", response_model=TicketDetailResponse)
def get_internal_ticket_detail(
    ticket_id: UUID,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> TicketDetailResponse:
    try:
        return ticketing_service.get_internal_ticket_detail(ticket_id=ticket_id)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.get("/axiom/tickets/{ticket_id}/attachments/{attachment_id}")
def download_internal_ticket_attachment(
    ticket_id: UUID,
    attachment_id: UUID,
    download: int = 0,
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> Response:
    try:
        attachment = ticketing_service.get_internal_attachment(
            ticket_id=ticket_id,
            attachment_id=attachment_id,
        )
        attachment_bytes = ticketing_service.read_attachment_bytes(attachment=attachment)
        if download:
            disposition = f'attachment; filename="{attachment.file_name}"'
        else:
            disposition = f'inline; filename="{attachment.file_name}"'
        headers = {"Content-Disposition": disposition}
        return Response(
            content=attachment_bytes,
            media_type=attachment.content_type,
            headers=headers,
        )
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.post(
    "/axiom/tickets/{ticket_id}/messages/public",
    response_model=TicketMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_internal_public_reply(
    ticket_id: UUID,
    request: Request,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
    db: Session = Depends(get_db_session),
) -> TicketMessageResponse:
    try:
        payload, attachments = await _parse_ticket_message_request(request)
        message = ticketing_service.add_internal_public_reply(
            ticket_id=ticket_id,
            payload=payload,
            current_internal_user=current_internal_user,
            attachments=attachments,
        )
        # Notify the vendor in real time (best-effort — never fails the request).
        ticket = db.query(Ticket).filter(Ticket.ticket_id == ticket_id).first()
        if ticket is not None:
            await _broadcast_vendor_ticket_event(
                ticket.vendor_id,
                "NEW_TICKET_MESSAGE",
                ticket_id=ticket_id,
                sender_display_name=current_internal_user.full_name or "Axiom User",
            )
            _create_vendor_ticket_notification(
                db,
                ticket_id=ticket_id,
                vendor_user_id=ticket.created_by_user_id,
                notification_type=TICKET_REPLY_NOTIFICATION_TYPE,
            )
        return TicketMessageResponse.model_validate(message, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.post(
    "/axiom/tickets/{ticket_id}/messages/internal",
    response_model=TicketMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_internal_note(
    ticket_id: UUID,
    request: Request,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> TicketMessageResponse:
    try:
        payload, attachments = await _parse_ticket_message_request(request)
        message = ticketing_service.add_internal_note(
            ticket_id=ticket_id,
            payload=payload,
            current_internal_user=current_internal_user,
            attachments=attachments,
        )
        return TicketMessageResponse.model_validate(message, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)


@router.patch("/axiom/tickets/{ticket_id}", response_model=TicketListItem)
async def update_internal_ticket(
    ticket_id: UUID,
    payload: TicketUpdateRequest,
    current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
    db: Session = Depends(get_db_session),
) -> TicketListItem:
    try:
        current_ticket = db.query(Ticket).filter(Ticket.ticket_id == ticket_id).first()
        previous_status = None
        if current_ticket is not None:
            previous_status = str(
                current_ticket.status.value
                if hasattr(current_ticket.status, "value")
                else current_ticket.status
            )
        ticket = ticketing_service.update_ticket(
            ticket_id=ticket_id,
            payload=payload,
            current_internal_user=current_internal_user,
        )
        if payload.status is not None and payload.status != previous_status:
            await _broadcast_vendor_ticket_event(
                ticket.vendor_id,
                "TICKET_STATUS_CHANGED",
                ticket_id=ticket.ticket_id,
                sender_display_name=current_internal_user.full_name or "Axiom User",
            )
            _create_vendor_ticket_notification(
                db,
                ticket_id=ticket.ticket_id,
                vendor_user_id=ticket.created_by_user_id,
                notification_type=TICKET_STATUS_NOTIFICATION_TYPE,
            )
        return TicketListItem.model_validate(ticket, from_attributes=True)
    except TicketingServiceError as exc:
        _raise_http_for_ticketing_error(exc)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/axiom/tickets/auto-close")
def auto_close_stale_tickets(
    _current_internal_user: InternalUser = Depends(get_current_internal_user),
    ticketing_service: TicketingService = Depends(get_ticketing_service),
) -> dict:
    """Close tickets that have been in WAITING_ON_VENDOR or RESOLVED status
    with no vendor response for longer than the configured threshold."""
    return ticketing_service.auto_close_stale_tickets()

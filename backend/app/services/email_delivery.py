from __future__ import annotations

import html
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
import json
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class EmailDeliveryResult:
    preview_code: str | None = None
    preview_link: str | None = None


@dataclass(slots=True)
class EmailAttachment:
    file_name: str
    content_type: str
    content_base64: str


@dataclass(slots=True)
class OutboundEmailMessage:
    recipient_email: str
    recipient_name: str
    subject: str
    html_body: str
    text_body: str
    from_address: str
    from_name: str
    attachments: list["EmailAttachment"] | None = None


@dataclass(slots=True)
class PasswordResetEmailMessage:
    recipient_email: str
    recipient_name: str
    otp_code: str
    expires_in_minutes: int
    from_address: str
    from_name: str


@dataclass(slots=True)
class VendorInviteEmailMessage:
    recipient_email: str
    recipient_name: str
    vendor_name: str
    role: str
    setup_link: str
    expires_at: datetime
    from_address: str
    from_name: str


@dataclass(slots=True)
class VendorInviteEmailPreview:
    subject: str
    from_address: str
    from_name: str
    support_email: str
    signature_name: str
    signature_title: str
    invoice_cutover_date: str


@dataclass(slots=True)
class VendorTicketStatusEmailMessage:
    recipient_email: str
    recipient_name: str
    ticket_number: str
    ticket_subject: str
    notification_kind: str
    from_address: str
    from_name: str


@dataclass(slots=True)
class ComplianceExpiryEmailMessage:
    recipient_email: str
    recipient_name: str
    document_label: str
    days_until_expiry: int
    expires_on: str
    notification_kind: str  # "EXPIRING" or "EXPIRED"
    from_address: str
    from_name: str


class EmailDeliveryError(Exception):
    pass


class EmailDeliveryClient:
    def send_email(
        self,
        message: OutboundEmailMessage,
    ) -> EmailDeliveryResult:
        raise NotImplementedError


class LoggingEmailDeliveryClient(EmailDeliveryClient):
    def __init__(self, *, settings: Settings) -> None:
        self._settings = settings

    def send_email(
        self,
        message: OutboundEmailMessage,
    ) -> EmailDeliveryResult:
        logger.info(
            "Email prepared for delivery",
            extra={
                "recipient_email": message.recipient_email,
                "recipient_name": message.recipient_name,
                "subject": message.subject,
            },
        )

        return EmailDeliveryResult()


class MicrosoftGraphEmailDeliveryClient(EmailDeliveryClient):
    def __init__(self, *, settings: Settings) -> None:
        self._settings = settings
        self._access_token: str | None = None
        self._access_token_expires_at: datetime | None = None

    def send_email(
        self,
        message: OutboundEmailMessage,
    ) -> EmailDeliveryResult:
        access_token = self._get_access_token()
        sender_user = quote(message.from_address, safe="")
        endpoint = f"{self._settings.graph_api_base_url.rstrip('/')}/users/{sender_user}/sendMail"
        graph_message: dict = {
            "subject": message.subject,
            "body": {
                "contentType": "HTML",
                "content": message.html_body,
            },
            "toRecipients": [
                {
                    "emailAddress": {
                        "address": message.recipient_email,
                        "name": message.recipient_name,
                    }
                }
            ],
        }
        if message.attachments:
            graph_message["attachments"] = [
                {
                    "@odata.type": "#microsoft.graph.fileAttachment",
                    "name": attachment.file_name,
                    "contentType": attachment.content_type,
                    "contentBytes": attachment.content_base64,
                }
                for attachment in message.attachments
            ]
        payload = {"message": graph_message}
        request = Request(
            endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )

        try:
            with urlopen(request, timeout=20) as response:
                if response.status != 202:
                    raise EmailDeliveryError(
                        f"Graph sendMail returned unexpected status {response.status}."
                    )
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise EmailDeliveryError(
                f"Graph sendMail request failed with status {exc.code}: {detail}"
            ) from exc
        except URLError as exc:
            raise EmailDeliveryError(
                f"Graph sendMail request failed: {exc.reason}"
            ) from exc

        return EmailDeliveryResult()

    def _get_access_token(self) -> str:
        now = datetime.now(UTC)
        if (
            self._access_token is not None
            and self._access_token_expires_at is not None
            and now + timedelta(seconds=60) < self._access_token_expires_at
        ):
            return self._access_token

        token_url = (
            f"https://login.microsoftonline.com/{self._settings.azure_tenant_id.strip()}"
            "/oauth2/v2.0/token"
        )
        payload = urlencode(
            {
                "client_id": self._settings.azure_client_id,
                "client_secret": self._settings.azure_client_secret,
                "scope": self._settings.graph_scope,
                "grant_type": "client_credentials",
            }
        ).encode("utf-8")
        request = Request(
            token_url,
            data=payload,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )

        try:
            with urlopen(request, timeout=20) as response:
                data = json.loads(response.read().decode("utf-8"))
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise EmailDeliveryError(
                f"Graph token request failed with status {exc.code}: {detail}"
            ) from exc
        except URLError as exc:
            raise EmailDeliveryError(
                f"Graph token request failed: {exc.reason}"
            ) from exc

        access_token = str(data.get("access_token", "")).strip()
        expires_in = int(data.get("expires_in", 0) or 0)
        if not access_token or expires_in <= 0:
            raise EmailDeliveryError("Graph token response did not include a valid access token.")

        self._access_token = access_token
        self._access_token_expires_at = now + timedelta(seconds=expires_in)
        return access_token


class PasswordResetEmailSender:
    def __init__(self, *, client: EmailDeliveryClient, settings: Settings) -> None:
        self._client = client
        self._settings = settings

    def send_password_reset_otp(
        self,
        message: PasswordResetEmailMessage,
    ) -> EmailDeliveryResult:
        subject = "Your Axiom Vendor Portal verification code"
        html_body = self._build_html_body(message)
        text_body = self._build_text_body(message)
        result = self._client.send_email(
            OutboundEmailMessage(
                recipient_email=message.recipient_email,
                recipient_name=message.recipient_name,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                from_address=message.from_address,
                from_name=message.from_name,
            )
        )
        if self._settings.environment in {"local", "development"}:
            result.preview_code = message.otp_code
        return result

    @staticmethod
    def _build_text_body(message: PasswordResetEmailMessage) -> str:
        return (
            f"Hello {message.recipient_name},\n\n"
            "We received a request to reset your Axiom Vendor Portal password.\n"
            f"Your verification code is: {message.otp_code}\n\n"
            f"This code expires in {message.expires_in_minutes} minutes.\n"
            "If you did not request this, you can ignore this email.\n"
        )

    @staticmethod
    def _build_html_body(message: PasswordResetEmailMessage) -> str:
        recipient_name = html.escape(message.recipient_name)
        otp_code = html.escape(message.otp_code)
        return (
            f"<p>Hello {recipient_name},</p>"
            "<p>We received a request to reset your Axiom Vendor Portal password.</p>"
            f"<p><strong>Your verification code is: {otp_code}</strong></p>"
            f"<p>This code expires in {message.expires_in_minutes} minutes.</p>"
            "<p>If you did not request this, you can ignore this email.</p>"
        )


class VendorInviteEmailSender:
    def __init__(self, *, client: EmailDeliveryClient, settings: Settings) -> None:
        self._client = client
        self._settings = settings

    def build_preview(self, message: VendorInviteEmailMessage) -> VendorInviteEmailPreview:
        return VendorInviteEmailPreview(
            subject=self._build_subject(),
            from_address=message.from_address,
            from_name=message.from_name,
            support_email=self._get_support_email(message),
            signature_name=self._get_signature_name(),
            signature_title=self._get_signature_title(),
            invoice_cutover_date=self._get_invoice_cutover_date(),
        )

    def send_vendor_invite(
        self,
        message: VendorInviteEmailMessage,
    ) -> EmailDeliveryResult:
        subject = self._build_subject()
        html_body = self._build_html_body(message)
        text_body = self._build_text_body(message)
        result = self._client.send_email(
            OutboundEmailMessage(
                recipient_email=message.recipient_email,
                recipient_name=message.recipient_name,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                from_address=message.from_address,
                from_name=message.from_name,
            )
        )
        if self._settings.environment in {"local", "development"}:
            result.preview_link = message.setup_link
        return result

    def _build_subject(self) -> str:
        return "Welcome to the Axiom Vendor Portal"

    def _build_text_body(self, message: VendorInviteEmailMessage) -> str:
        support_email = self._get_support_email(message)
        signature_name = self._get_signature_name()
        signature_title = self._get_signature_title()
        invoice_cutover_date = self._get_invoice_cutover_date()
        return (
            f"Dear {message.vendor_name},\n\n"
            "We’re excited to introduce the Axiom Vendor Portal, a new platform built "
            "to make working together more streamlined and transparent.\n\n"
            "Through the portal, you will be able to:\n"
            "• Submit and track invoices\n"
            "• Raise and manage service tickets\n"
            "• Communicate directly with our team in one place\n\n"
            "This is not meant to replace the relationship you have with our team. "
            "It simply gives us all better visibility, cleaner records, and a more "
            "organized way to stay on top of everything.\n\n"
            "Getting started is simple:\n"
            f"Click the link below to create your account: {message.setup_link}\n"
            "(If the link is not clickable, copy and paste it into your browser.)\n"
            "Set your password and complete your profile\n"
            "Start submitting invoices and tickets through the portal\n\n"
            f"Please note that beginning {invoice_cutover_date}, invoices submitted "
            "by email will no longer be processed. The portal will be the only "
            "accepted channel for invoice submissions moving forward.\n\n"
            "We will continue to add features over time to improve how we work together.\n\n"
            "If you have any questions or need help getting set up, feel free to "
            f"reach out to us at {support_email}. We are happy to help.\n\n"
            "Thank you for your partnership. We look forward to continuing to work together.\n\n"
            "Best regards,\n"
            f"{signature_name}\n"
            f"{signature_title}\n"
            "Axiom Global Technologies\n"
        )

    def _build_html_body(self, message: VendorInviteEmailMessage) -> str:
        vendor_name = html.escape(message.vendor_name)
        setup_link = html.escape(message.setup_link, quote=True)
        link_text = html.escape(message.setup_link)
        support_email = html.escape(self._get_support_email(message))
        signature_name = html.escape(self._get_signature_name())
        signature_title = html.escape(self._get_signature_title())
        invoice_cutover_date = html.escape(self._get_invoice_cutover_date())
        return (
            f"<p>Dear {vendor_name},</p>"
            "<p>We&rsquo;re excited to introduce the <strong>Axiom Vendor Portal</strong>, "
            "a new platform built to make working together more streamlined and transparent.</p>"
            "<p>Through the portal, you will be able to:</p>"
            "<ul>"
            "<li>Submit and track invoices</li>"
            "<li>Raise and manage service tickets</li>"
            "<li>Communicate directly with our team in one place</li>"
            "</ul>"
            "<p>This is not meant to replace the relationship you have with our team. "
            "It simply gives us all better visibility, cleaner records, and a more "
            "organized way to stay on top of everything.</p>"
            "<p><strong>Getting started is simple:</strong></p>"
            "<ol>"
            "<li>Click the link below to create your account.</li>"
            "<li>Set your password and complete your profile.</li>"
            "<li>Start submitting invoices and tickets through the portal.</li>"
            "</ol>"
            "<div style=\"margin:16px 0;padding:12px;border:1px solid #e9d5ff;"
            "background:#faf5ff;border-radius:8px;word-break:break-all;\">"
            f"<a href=\"{setup_link}\">{link_text}</a>"
            "</div>"
            "<p style=\"font-size:12px;color:#6b7280;\">If the link is not clickable, "
            "copy and paste it into your browser.</p>"
            f"<p>Please note that beginning <strong>{invoice_cutover_date}</strong>, "
            "invoices submitted by email will no longer be processed. The portal will "
            "be the only accepted channel for invoice submissions moving forward.</p>"
            "<p>We will continue to add features over time to improve how we work together.</p>"
            f"<p>If you have any questions or need help getting set up, feel free to "
            f"reach out to us at <a href=\"mailto:{support_email}\">{support_email}</a>. "
            "We are happy to help.</p>"
            "<p>Thank you for your partnership. We look forward to continuing to work together.</p>"
            f"<p>Best regards,<br>{signature_name}<br>{signature_title}<br>"
            "Axiom Global Technologies</p>"
        )

    def _get_support_email(self, message: VendorInviteEmailMessage) -> str:
        return self._settings.vendor_portal_support_email.strip() or message.from_address

    def _get_signature_name(self) -> str:
        return self._settings.vendor_portal_invite_signature_name.strip() or "Axiom Team"

    def _get_signature_title(self) -> str:
        return self._settings.vendor_portal_invite_signature_title.strip() or "Vendor Portal Support"

    def _get_invoice_cutover_date(self) -> str:
        return (
            self._settings.vendor_portal_invoice_cutover_date.strip()
            or "the communicated go-live date"
        )


class VendorTicketStatusEmailSender:
    def __init__(self, *, client: EmailDeliveryClient, settings: Settings) -> None:
        self._client = client
        self._settings = settings

    def send_vendor_ticket_status_email(
        self,
        message: VendorTicketStatusEmailMessage,
    ) -> EmailDeliveryResult:
        return self._client.send_email(
            OutboundEmailMessage(
                recipient_email=message.recipient_email,
                recipient_name=message.recipient_name,
                subject=self._build_subject(message),
                html_body=self._build_html_body(message),
                text_body=self._build_text_body(message),
                from_address=message.from_address,
                from_name=message.from_name,
            )
        )

    @staticmethod
    def _build_subject(message: VendorTicketStatusEmailMessage) -> str:
        if message.notification_kind == "AUTO_CLOSE_WARNING":
            return f"Action needed: {message.ticket_number} will close in 2 business days"
        if message.notification_kind == "AUTO_CLOSED":
            return f"{message.ticket_number} was auto-closed after inactivity"
        return f"Update on ticket {message.ticket_number}"

    @staticmethod
    def _build_text_body(message: VendorTicketStatusEmailMessage) -> str:
        if message.notification_kind == "AUTO_CLOSE_WARNING":
            return (
                f"Hello {message.recipient_name},\n\n"
                "We have not received a response on the ticket below for 3 business days:\n\n"
                f"Ticket: {message.ticket_number}\n"
                f"Subject: {message.ticket_subject}\n\n"
                "Please reply within the next 2 business days if the issue is still open. "
                "If we do not hear back, the ticket will be closed automatically.\n"
            )
        if message.notification_kind == "AUTO_CLOSED":
            return (
                f"Hello {message.recipient_name},\n\n"
                "The ticket below was automatically closed after 5 business days without a vendor response:\n\n"
                f"Ticket: {message.ticket_number}\n"
                f"Subject: {message.ticket_subject}\n\n"
                "If you still need help, you can reopen the ticket from the portal.\n"
            )
        return (
            f"Hello {message.recipient_name},\n\n"
            f"There is an update on ticket {message.ticket_number}.\n"
        )

    @staticmethod
    def _build_html_body(message: VendorTicketStatusEmailMessage) -> str:
        recipient_name = html.escape(message.recipient_name)
        ticket_number = html.escape(message.ticket_number)
        ticket_subject = html.escape(message.ticket_subject)
        if message.notification_kind == "AUTO_CLOSE_WARNING":
            return (
                f"<p>Hello {recipient_name},</p>"
                "<p>We have not received a response on the ticket below for "
                "<strong>3 business days</strong>:</p>"
                "<div style=\"margin:16px 0;padding:12px;border:1px solid #e5e7eb;"
                "background:#f9fafb;border-radius:8px;\">"
                f"<p style=\"margin:0;\"><strong>Ticket:</strong> {ticket_number}</p>"
                f"<p style=\"margin:8px 0 0;\"><strong>Subject:</strong> {ticket_subject}</p>"
                "</div>"
                "<p>Please reply within the next <strong>2 business days</strong> if the issue "
                "is still open. If we do not hear back, the ticket will be closed automatically.</p>"
            )
        if message.notification_kind == "AUTO_CLOSED":
            return (
                f"<p>Hello {recipient_name},</p>"
                "<p>The ticket below was automatically closed after "
                "<strong>5 business days</strong> without a vendor response:</p>"
                "<div style=\"margin:16px 0;padding:12px;border:1px solid #e5e7eb;"
                "background:#f9fafb;border-radius:8px;\">"
                f"<p style=\"margin:0;\"><strong>Ticket:</strong> {ticket_number}</p>"
                f"<p style=\"margin:8px 0 0;\"><strong>Subject:</strong> {ticket_subject}</p>"
                "</div>"
                "<p>If you still need help, you can reopen the ticket from the portal.</p>"
            )
        return f"<p>Hello {recipient_name},</p><p>There is an update on ticket {ticket_number}.</p>"


class ComplianceExpiryEmailSender:
    def __init__(self, *, client: EmailDeliveryClient, settings: Settings) -> None:
        self._client = client
        self._settings = settings

    def send_compliance_expiry_email(
        self,
        message: ComplianceExpiryEmailMessage,
    ) -> EmailDeliveryResult:
        return self._client.send_email(
            OutboundEmailMessage(
                recipient_email=message.recipient_email,
                recipient_name=message.recipient_name,
                subject=self._build_subject(message),
                html_body=self._build_html_body(message),
                text_body=self._build_text_body(message),
                from_address=message.from_address,
                from_name=message.from_name,
            )
        )

    @staticmethod
    def _build_subject(message: ComplianceExpiryEmailMessage) -> str:
        if message.notification_kind == "EXPIRED":
            return f"Action needed: your {message.document_label} has expired"
        if message.days_until_expiry <= 1:
            return f"Action needed: your {message.document_label} expires tomorrow"
        return (
            f"Action needed: your {message.document_label} expires in "
            f"{message.days_until_expiry} days"
        )

    @staticmethod
    def _build_text_body(message: ComplianceExpiryEmailMessage) -> str:
        if message.notification_kind == "EXPIRED":
            return (
                f"Hello {message.recipient_name},\n\n"
                f"Your compliance document below expired on {message.expires_on}:\n\n"
                f"Document: {message.document_label}\n\n"
                "Please upload a current version through the Axiom Vendor Portal to keep "
                "your account in good standing and avoid delays processing your invoices.\n"
            )
        return (
            f"Hello {message.recipient_name},\n\n"
            f"Your compliance document below is due to expire on {message.expires_on} "
            f"({message.days_until_expiry} day(s) from now):\n\n"
            f"Document: {message.document_label}\n\n"
            "Please upload a renewed version through the Axiom Vendor Portal before it "
            "lapses to avoid delays processing your invoices.\n"
        )

    @staticmethod
    def _build_html_body(message: ComplianceExpiryEmailMessage) -> str:
        recipient_name = html.escape(message.recipient_name)
        document_label = html.escape(message.document_label)
        expires_on = html.escape(message.expires_on)
        if message.notification_kind == "EXPIRED":
            intro = (
                "<p>Your compliance document below "
                f"<strong>expired on {expires_on}</strong>:</p>"
            )
            action = (
                "<p>Please upload a current version through the Axiom Vendor Portal to keep "
                "your account in good standing and avoid delays processing your invoices.</p>"
            )
        else:
            days = html.escape(str(message.days_until_expiry))
            intro = (
                "<p>Your compliance document below is due to expire on "
                f"<strong>{expires_on}</strong> ({days} day(s) from now):</p>"
            )
            action = (
                "<p>Please upload a renewed version through the Axiom Vendor Portal before "
                "it lapses to avoid delays processing your invoices.</p>"
            )
        return (
            f"<p>Hello {recipient_name},</p>"
            f"{intro}"
            "<div style=\"margin:16px 0;padding:12px;border:1px solid #e5e7eb;"
            "background:#f9fafb;border-radius:8px;\">"
            f"<p style=\"margin:0;\"><strong>Document:</strong> {document_label}</p>"
            "</div>"
            f"{action}"
        )


class ResendEmailDeliveryClient(EmailDeliveryClient):
    """Send transactional email via the Resend HTTP API.

    The portal's frontend already uses Resend for the e-signature mail; this
    keeps the backend's onboarding-invite and password-reset OTP mail on the
    same provider. The User-Agent header is required — datacenter requests
    without one get blocked by Cloudflare (error 1010).
    """

    _ENDPOINT = "https://api.resend.com/emails"

    def __init__(self, *, settings: Settings) -> None:
        self._api_key = settings.resend_api_key.strip()

    def send_email(self, message: OutboundEmailMessage) -> EmailDeliveryResult:
        from_field = f"{message.from_name} <{message.from_address}>"
        payload = json.dumps({
            "from": from_field,
            "to": [message.recipient_email],
            "subject": message.subject,
            "html": message.html_body,
            "text": message.text_body,
        }).encode("utf-8")
        request = Request(
            self._ENDPOINT,
            data=payload,
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
                "User-Agent": "AxiomVendorPortal/1.0",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=20) as response:
                if response.status not in (200, 201):
                    raise EmailDeliveryError(
                        f"Resend returned unexpected status {response.status}."
                    )
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise EmailDeliveryError(
                f"Resend request failed with status {exc.code}: {detail}"
            ) from exc
        except URLError as exc:
            raise EmailDeliveryError(
                f"Resend request failed: {exc.reason}"
            ) from exc

        logger.info(
            "Email sent via Resend",
            extra={
                "recipient_email": message.recipient_email,
                "subject": message.subject,
            },
        )
        return EmailDeliveryResult()


def build_email_delivery_client(*, settings: Settings) -> EmailDeliveryClient:
    if settings.email_delivery_provider == "graph":
        return MicrosoftGraphEmailDeliveryClient(settings=settings)
    if settings.email_delivery_provider == "resend":
        return ResendEmailDeliveryClient(settings=settings)
    return LoggingEmailDeliveryClient(settings=settings)


def _format_human_datetime(value: datetime) -> str:
    local_value = value.astimezone()
    offset = local_value.utcoffset() or timedelta()
    total_minutes = int(offset.total_seconds() // 60)
    sign = "+" if total_minutes >= 0 else "-"
    abs_minutes = abs(total_minutes)
    hours, minutes = divmod(abs_minutes, 60)
    offset_label = f"GMT{sign}{hours}:{minutes:02d}"
    hour = local_value.hour % 12 or 12
    minute = f"{local_value.minute:02d}"
    meridiem = "AM" if local_value.hour < 12 else "PM"
    return (
        f"{local_value.strftime('%A')}, {local_value.strftime('%B')} {local_value.day}, "
        f"{local_value.year} at {hour}:{minute} {meridiem} {offset_label}"
    )

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
os.chdir(BACKEND_ROOT)
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.api.dependencies import get_email_delivery_client
from app.core.config import get_settings
from app.services.email_delivery import OutboundEmailMessage


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Send a test email through the backend's configured delivery provider."
    )
    parser.add_argument("email", help="Recipient email address.")
    parser.add_argument(
        "--name",
        default="Vendor Portal Test Recipient",
        help="Recipient display name.",
    )
    parser.add_argument(
        "--subject",
        default="Vendor Portal email service test",
        help="Subject line for the test email.",
    )
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    settings = get_settings()
    client = get_email_delivery_client()

    result = client.send_email(
        OutboundEmailMessage(
            recipient_email=args.email.strip(),
            recipient_name=args.name.strip(),
            subject=args.subject.strip(),
            html_body=(
                f"<p>Hello {args.name.strip()},</p>"
                "<p>This is a test email from the Vendor Portal backend.</p>"
            ),
            text_body=(
                f"Hello {args.name.strip()},\n\n"
                "This is a test email from the Vendor Portal backend.\n"
            ),
            from_address=settings.password_reset_email_from_address,
            from_name=settings.password_reset_email_from_name,
        )
    )

    print(f"Recipient: {args.email.strip()}")
    print(f"Environment: {settings.environment}")
    print(f"Delivery provider: {settings.email_delivery_provider}")
    print(f"Client implementation: {client.__class__.__name__}")

    if settings.email_delivery_provider == "logging":
        print("Logging provider selected. No external email was sent.")
    elif result.preview_code:
        print(f"Preview OTP: {result.preview_code}")
    elif result.preview_link:
        print(f"Preview link: {result.preview_link}")
    else:
        print("Email dispatch request completed.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

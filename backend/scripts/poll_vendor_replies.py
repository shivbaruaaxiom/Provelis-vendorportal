"""Poll the MS Graph mailbox for vendor replies and ingest them.

Correlates each reply (via the [VP-<token>] subject tag) to an outreach, parses
candidate details, stores any resume attachment, and creates an EMAIL-sourced
vendor_submission.

Usage:
    python scripts/poll_vendor_replies.py

Requires AZURE_* Graph credentials with Mail.Read and a reply inbox UPN
(SOURCING_REPLY_INBOX_UPN, or defaults to the outreach from-address).
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.session import SessionLocal  # noqa: E402
from app.services.sourcing.inbound import InboundIngestionService  # noqa: E402


def main() -> int:
    session = SessionLocal()
    try:
        service = InboundIngestionService(session)
        summary = service.ingest_once()
        service.close()
        s = summary
        print(
            f"scanned={s.scanned} new={s.new} matched_created={s.matched_created} "
            f"no_token={s.no_token} no_match={s.no_match} duplicates={s.duplicates} "
            f"errors={s.errors}"
        )
        if s.notes:
            print("notes:", s.notes[:5])
        return 0
    finally:
        session.close()


if __name__ == "__main__":
    raise SystemExit(main())

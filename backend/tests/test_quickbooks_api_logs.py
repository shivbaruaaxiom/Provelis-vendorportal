from __future__ import annotations

from app.services.quickbooks_api_logs import (
    QuickbooksApiErrorLogData,
    QuickbooksApiLogService,
)


class FakeSession:
    def __init__(self) -> None:
        self.added = []
        self.committed = False
        self.closed = False
        self.rolled_back = False

    def add(self, value) -> None:
        self.added.append(value)

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        self.rolled_back = True

    def close(self) -> None:
        self.closed = True


def test_log_error_persists_sanitized_failure_row() -> None:
    session = FakeSession()
    service = QuickbooksApiLogService(session_factory=lambda: session)

    service.log_error(
        QuickbooksApiErrorLogData(
            api_area="qbo_accounting",
            method="POST",
            url=(
                "https://sandbox-quickbooks.api.intuit.com/v3/company/realm-123"
                "/query?query=SELECT+*+FROM+Vendor"
            ),
            realm_id="realm-123",
            environment="sandbox",
            status_code=400,
            intuit_tid="gw-test-tid",
            error_type="HTTPError",
            error_message="QuickBooks API request failed with status 400.",
            error_detail='{"Fault":{"Error":[{"Message":"Invalid query"}]}}',
            request_body={
                "DisplayName": "Vendor",
                "TaxIdentifier": "12-3456789",
                "Nested": {"refresh_token": "secret-refresh"},
            },
            response_body='{"Fault":{"Error":[{"Message":"Invalid query"}]}}',
        )
    )

    assert session.committed is True
    assert session.closed is True
    assert session.rolled_back is False
    assert len(session.added) == 1

    row = session.added[0]
    assert row.success is False
    assert row.api_area == "qbo_accounting"
    assert row.method == "POST"
    assert row.realm_id == "realm-123"
    assert row.environment == "sandbox"
    assert row.status_code == 400
    assert row.intuit_tid == "gw-test-tid"
    assert row.qbo_entity == "Vendor"
    assert row.request_body_json["TaxIdentifier"] == "[REDACTED]"
    assert row.request_body_json["Nested"]["refresh_token"] == "[REDACTED]"
    assert row.response_body_json["Fault"]["Error"][0]["Message"] == "Invalid query"
    assert row.response_body_text is None

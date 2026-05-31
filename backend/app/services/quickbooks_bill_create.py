from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.services.quickbooks_client import QuickbooksClient


@dataclass(slots=True)
class QuickbooksBillCreateResult:
    realm_id: str
    created: dict[str, Any]


class QuickbooksBillCreateService:
    def __init__(self, *, quickbooks_client: QuickbooksClient) -> None:
        self._quickbooks_client = quickbooks_client

    def create_bill(
        self,
        *,
        payload: dict[str, Any],
    ) -> QuickbooksBillCreateResult:
        connection = self._quickbooks_client.get_active_connection()
        response = self._quickbooks_client.request_company_json(
            method="POST",
            realm_id=connection.realm_id,
            company_path="/bill",
            json_body=payload,
        )
        if not isinstance(response, dict):
            raise ValueError("QuickBooks returned an unexpected bill payload.")

        return QuickbooksBillCreateResult(
            realm_id=connection.realm_id,
            created=response,
        )

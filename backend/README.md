# Vendor Portal Backend

FastAPI backend scaffolded for long-term growth. The structure separates API routing, configuration, services, repositories, schemas, and database setup so new modules can be added without reorganizing the project later.

## Structure

```text
backend/
├── app/
│   ├── api/
│   │   ├── dependencies.py
│   │   └── v1/
│   │       ├── endpoints/
│   │       └── router.py
│   ├── core/
│   │   ├── config.py
│   │   └── logging.py
│   ├── db/
│   │   ├── base.py
│   │   └── session.py
│   ├── models/
│   ├── repositories/
│   ├── schemas/
│   ├── services/
│   └── main.py
├── tests/
├── .env.example
└── pyproject.toml
```

## Quick Start

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -e .[dev]
copy .env.example .env
uvicorn app.main:app --reload
```

The backend resolves its database connection in this order:

- `POSTGRES_URI` or `DATABASE_URL` when provided directly.
- Azure PostgreSQL settings (`AZURE_DB_HOST`, `AZURE_DB_PORT`, `AZURE_DB_NAME`,
  `AZURE_DB_USER`, `AZURE_DB_PASSWORD`, `AZURE_DB_SSLMODE`) when the direct URI is blank.

That keeps host migrations within PostgreSQL as a configuration change instead of a code change.

## QuickBooks Hourly Sync

The backend now supports an hourly QuickBooks sync scheduler for the MVP hybrid model:

- Manual sync endpoints remain available.
- Automatic sync runs every hour at the configured minute.
- Supported scheduled entities are `purchase_orders`, `vendors`, `workers`, and `bills`.

Configuration:

- `QB_HOURLY_SYNC_ENABLED=true`
- `QB_HOURLY_SYNC_MINUTE=0`
- `QB_HOURLY_SYNC_ENTITIES=["purchase_orders","vendors","workers","bills"]`

For a PO-only rollout, set:

- `QB_HOURLY_SYNC_ENTITIES=["purchase_orders"]`

The Axiom sync monitor can pause and resume the hourly scheduler. Apply
`backend/db/scripts/create_quickbooks_scheduler_controls.sql` so that pause state
survives backend restarts.

## QuickBooks Bill Tables (Required for Vendor Invoice Status)

The vendor invoice-status endpoint (`GET /api/v1/vendor/invoices/status`) depends on:

- `qb_bills`
- `qb_bill_payments`
- `qb_bill_payment_links`

Apply `backend/db/scripts/create_quickbooks_bill_tables.sql` to the database configured by
`POSTGRES_URI` before testing vendor login/dashboard invoice status flows.

## Password Reset Table

The forgot-password OTP flow depends on the `password_reset_requests` table.

Apply `backend/db/scripts/create_password_reset_requests.sql` to the database configured by
`POSTGRES_URI` before using the forgot-password endpoints.

For existing databases that already have onboarding/reset support tables, also apply:

- `backend/db/scripts/harden_auth_support_tables.sql`

## Email Delivery

Both vendor onboarding emails and forgot-password OTP emails now use the same delivery provider.

Configuration:

- `EMAIL_DELIVERY_PROVIDER=logging` for local/dev preview behavior
- `EMAIL_DELIVERY_PROVIDER=graph` to send through Microsoft Graph
- `EMAIL_SENDER_ADDRESS` should be the mailbox or user principal that Graph sends from
- `EMAIL_SENDER_NAME` is the display name used by templates
- `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`
- `GRAPH_API_BASE_URL=https://graph.microsoft.com/v1.0`
- `GRAPH_SCOPE=https://graph.microsoft.com/.default`

To manually test the configured email provider:

```bash
backend\venv\Scripts\python.exe backend\scripts\send_test_email.py you@example.com
```

## Next Steps

- Add domain-specific modules under `app/models`, `app/repositories`, `app/services`, and `app/api/v1/endpoints`.
- Introduce Alembic migrations once the first persistent models are defined.
- Set either `POSTGRES_URI` or the `AZURE_DB_*` variables in `.env` for the target database.


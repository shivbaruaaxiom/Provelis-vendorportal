# Axiom Vendor Portal - 5-Week Execution Plan

## Week 1 - Foundation

- **Human (Axiom team)**
  - Confirm target tech stack (for example Azure App Service + Node/.NET + PostgreSQL) and provision environments plus credentials.
  - Finalize user stories for vendor login, admin console shell, and data-sync boundaries with QuickBooks.
  - Provide access to existing QuickBooks sandbox/company for connector scaffolding.
  - Create or provision a dedicated non-production QuickBooks Online sandbox/company for development testing and keep credentials ready for later production hand-off.
  - Provision the transactional database instance (PostgreSQL or SQL Server) and run the initial vendor portal schema.
  - Choose the MCP runtime/provider (for example an OpenAI MCP host or self-hosted service) and stand up a dev instance with network access to the API tier.
- **Codex (AI partner)**
  - Draft detailed ERD covering vendor auth, PO sync tables, invoices, tickets, and audit events.
  - Generate starter API contracts (OpenAPI snippet) for auth, PO sync, and invoice endpoints.
  - Produce scaffolding code/templates for the portal shell (React) and API project (NestJS or .NET) per chosen stack.
  - Deliver ready-to-run SQL schema scripts for PostgreSQL and SQL Server that align with the ERD.
  - Outline how API endpoints will expose MCP tools (resource + action definitions) and provide a sample MCP manifest.

## Week 2 - Open Weeks and Invoice Drafting

- **Human**
  - Supply sample QuickBooks PO exports and mapping notes for fields such as PO line IDs, vendor IDs, and customer references.
  - Validate UX wireframes for Open Weeks to Bill and invoice creation screens with finance stakeholders.
  - Stand up blob or object storage (or confirm existing) for invoice and timesheet attachments.
  - Define which internal operations stay API-only versus which should be callable as MCP tools for automation partners.
- **Codex**
  - Build sync job logic (pseudo-code or actual scripts) to ingest PO lines into qb_po_lines.
  - Implement portal UI table plus selection flow driven by the synced data model.
  - Create API handlers for invoice headers, line creation, and attachment metadata handling.
  - Draft the first MCP tool implementations (for example `list_open_po_lines`, `create_invoice_draft`) that wrap those endpoints.

## Week 3 - Validation, Exceptions, Ticket Creation

- **Human**
  - Approve validation and tolerance rules (hours, rates, duplicate protection) and the rejection reason taxonomy.
  - Define ticket categories, priorities, and SLAs acceptable to vendor management.
  - Identify internal approvers who will triage exception and ticket queues.
  - Decide governance for MCP usage (allowed roles, auditing expectations, fallback path if MCP is unavailable).
- **Codex**
  - Code the validation service (rule engine or SQL procedures) that tags invoice lines as MATCHED/MISMATCH/etc.
  - Wire exception queue UI plus API (list, detail, remediation actions) and the Create Ticket from Invoice workflow.
  - Document error and notification copy for vendors when submissions fail validation.
  - Extend MCP tools to cover validation review actions and ticket creation, including structured responses and telemetry hooks.

## Week 4 - Ticket Inbox and QuickBooks Bill Creation

- **Human**
  - Provide API keys or OAuth apps for QuickBooks bill creation plus acceptance criteria for accounting postings.
  - Decide on internal ticket assignment workflow (round-robin vs named owners) and any compliance logging needs.
  - Run a security review on portal communications (MFA, TLS certs, logging retention).
  - Decide MCP host placement (VNet/subnet, secret storage) and document how it reaches the API + QuickBooks connectors.
- **Codex**
  - Implement the admin ticket inbox UI with status transitions and threaded replies.
  - Build the QuickBooks integration client to push validated invoices and update PO line remaining/billed amounts.
  - Author automated tests (unit/integration mocks) covering bill export and ticket state transitions.
  - Ship MCP adapters for payment visibility and ticket triage so copilots/automations can call the same business logic via MCP.

## Week 5 - Pilot and Hardening

- **Human**
  - Select 5-10 pilot vendors, schedule enablement/training sessions, and gather qualitative feedback.
  - Execute UAT scripts across finance and operations, logging issues for remediation.
  - Approve the go/no-go plus rollback plan before broad rollout.
  - Nominate an owner for MCP operations (monitoring, secret rotation, vendor enablement) and document escalation paths.
- **Codex**
  - Compile pilot feedback into prioritized fixes and update the backlog.
  - Add in-app notifications and SLA timers per approved rules; produce monitoring dashboards/log queries.
  - Prepare launch collateral: admin runbook, vendor quick-start guide, MCP tool catalog, and a checklist for future sprints.

# Ticketing System Refactor Tasks (PRD-aligned)

## Goal
Upgrade the existing ticketing schema and backend so the portal supports PRD-required case management:
- portal-only vendor support
- linked invoice / PO / assignment / timesheet context
- threaded communication
- internal notes
- attachments
- SLA timers
- queue assignment
- audit trail
- vendor-safe access control

---

## 1. Database / Schema

### 1.1 Update `tickets`
Add fields:
- ticket_number (unique)
- created_by_user_type
- category
- priority
- status
- description
- linked_invoice_id
- linked_invoice_line_id
- linked_qb_po_id
- linked_qb_po_line_id
- linked_assignment_id
- linked_timesheet_id
- assigned_to_internal_user_id
- queue
- source_channel default 'PORTAL'
- first_response_due_at
- resolved_due_at
- first_response_at
- resolved_at
- closed_at
- last_message_at
- last_message_by_user_type
- escalated_at
- escalation_level default 0
- reopened_count default 0
- closed_reason

Add check constraints for:
- category
- priority
- status
- source_channel
- created_by_user_type

Add foreign keys where applicable.

### 1.2 Update `ticket_messages`
Add fields:
- sender_user_type
- sender_user_id
- message_type default 'PUBLIC_REPLY'
- is_visible_to_vendor default true
- updated_at

Add check constraints for:
- sender_user_type
- message_type

### 1.3 Update `ticket_attachments`
Add fields:
- message_id
- uploaded_by_user_type
- uploaded_by_user_id
- content_type
- file_size_bytes
- storage_provider
- created_at

Add FK from `message_id` to `ticket_messages.message_id`.

### 1.4 SLA handling
Option A (preferred for MVP):
- move SLA timestamps onto `tickets`
- keep `ticket_sla` only if already used elsewhere

Option B:
- retain `ticket_sla` but ensure it has:
  - policy_name
  - first_response_due_at
  - first_response_at
  - resolution_due_at
  - resolved_at
  - first_response_breached
  - resolution_breached

### 1.5 Add read tracking
Create `ticket_reads`:
- ticket_id
- user_type
- user_id
- last_read_message_at
Composite PK: (ticket_id, user_type, user_id)

### 1.6 Add ticket event logging
Either:
- extend `audit_events` to support ticket event types
or
- create `ticket_events`

Required event types:
- CREATED
- ASSIGNED
- REPLIED
- INTERNAL_NOTE_ADDED
- STATUS_CHANGED
- PRIORITY_CHANGED
- SLA_BREACHED
- CLOSED
- REOPENED

### 1.7 Add indexes
Create indexes on:
- tickets(vendor_id, status)
- tickets(queue, status)
- tickets(assigned_to_internal_user_id, status)
- tickets(last_message_at desc)
- ticket_messages(ticket_id, created_at)
- tickets(linked_invoice_id)
- tickets(linked_qb_po_line_id)
- tickets(linked_assignment_id)

---

## 2. Security / Access Control

### 2.1 Implement RLS or equivalent authorization
Requirements:
- vendor users can only access tickets for their own vendor_id
- vendor users can only see ticket_messages where is_visible_to_vendor = true
- vendor users cannot create INTERNAL_NOTE messages
- internal users can view/manage tickets based on role/queue
- finance admins can view all finance-related tickets

### 2.2 Add backend authorization checks
Validate:
- linked objects belong to the same vendor where required
- ticket creator has access to linked invoice/PO/assignment
- assignee must be an active internal user

---

## 3. Backend Services

### 3.1 Ticket create service
Support:
- category
- priority
- subject
- description
- optional linked object ids
- auto-generate ticket_number
- auto-set queue based on category
- auto-set SLA deadlines
- create audit event

### 3.2 Ticket reply service
Support:
- public reply
- internal note
- update last_message_at
- update status transitions:
  - vendor reply -> WAITING_ON_AXIOM
  - internal public reply -> WAITING_ON_VENDOR
- create notifications
- create audit event

### 3.3 Ticket status service
Support:
- OPEN
- WAITING_ON_AXIOM
- WAITING_ON_VENDOR
- RESOLVED
- CLOSED
- REOPENED

Require reason when closing or reopening.

### 3.4 Ticket assignment service
Support:
- assign to internal user
- change queue
- escalate
- create audit event

### 3.5 Attachment service
Support:
- upload attachment to ticket or message
- validate size/type
- store metadata
- secure download access

### 3.6 SLA job
Create background job to:
- detect first response breach
- detect resolution breach
- flag ticket / create notification / audit event

---

## 4. API Endpoints

### Vendor-facing
- POST /vendor/tickets
- GET /vendor/tickets
- GET /vendor/tickets/{ticket_id}
- POST /vendor/tickets/{ticket_id}/messages
- POST /vendor/tickets/{ticket_id}/attachments
- POST /vendor/tickets/{ticket_id}/read

### Internal-facing
- GET /admin/tickets
- GET /admin/tickets/{ticket_id}
- POST /admin/tickets/{ticket_id}/messages
- PATCH /admin/tickets/{ticket_id}/status
- PATCH /admin/tickets/{ticket_id}/assign
- PATCH /admin/tickets/{ticket_id}/priority
- POST /admin/tickets/{ticket_id}/read

### Filtering required
Support filters:
- status
- category
- priority
- queue
- assigned_to_me
- linked_invoice_id
- linked_qb_po_line_id
- vendor_id

---

## 5. Frontend Tasks

### Vendor portal
Build:
- ticket list page
- ticket detail page
- create ticket modal/page
- create ticket from invoice page
- create ticket from PO mismatch / validation exception shortcut
- attachment upload UI
- unread indicator
- status badge
- linked object chips (invoice / PO / assignment)

### Internal admin
Build:
- ticket inbox
- filters
- assignment controls
- internal note composer
- public reply composer
- linked object side panel
- SLA badges / breach indicators

---

## 6. Routing Rules

Implement initial category -> queue mapping:
- INVOICE_STATUS -> FINANCE
- PAYMENT_QUERY -> FINANCE
- PO_MISMATCH -> OPERATIONS
- HOURS_DISPUTE -> OPERATIONS
- RATE_DISPUTE -> FINANCE
- TECH_SUPPORT -> TECH_SUPPORT
- OTHER -> OPERATIONS

Make this config-driven if easy; otherwise hardcode for MVP.

---

## 7. Notifications

Create notifications for:
- ticket created
- internal reply
- vendor reply
- assignment change
- status change
- SLA breach

Do not send vendor email replies; portal remains the response channel.

---

## 8. Tests

Add tests for:
- vendor cannot access another vendor’s ticket
- vendor cannot see internal notes
- ticket can be linked to invoice / PO / assignment
- reply changes status correctly
- SLA deadlines calculated correctly
- queue auto-routing works
- assignee update works
- close/reopen logic works
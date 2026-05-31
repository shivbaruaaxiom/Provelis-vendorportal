# Ticket Audit Log And Lifecycle Header Proposal

## Current state

The codebase currently uses:

- `tickets`
- `ticket_messages`
- `ticket_attachments`

The live database dump already contains more ticketing support than the backend currently uses:

- `tickets.closed_at`
- `tickets.resolved_at`
- `tickets.last_message_at`
- `tickets.last_message_by_user_type`
- `tickets.closed_reason`
- `tickets.assigned_to_internal_user_id`
- `ticket_events`
- `ticket_reads`
- `ticket_sla`

The backend ORM and API schemas do not expose most of those fields, and the service layer does not write to `ticket_events`. As a result, the application cannot reliably render a lifecycle summary such as:

- Created
- Last updated
- Current status
- Closed by / closed at
- Reopened by / reopened at

## Recommendation

Do not introduce a second audit system. Reuse and formalize the existing `ticket_events` table as the canonical detailed audit log, and extend `tickets` only for lifecycle summary fields that must be read quickly by the header.

This keeps the design aligned with the product rule:

- Header = summary snapshot
- Thread = messages and notes
- Audit log = complete history

## Recommended model split

### 1. `tickets` = current snapshot + header summary

Keep `tickets` as the source of truth for the current state and the header-friendly milestone timestamps.

Required fields on `tickets`:

- `ticket_id`
- `status`
- `created_at`
- `updated_at`
- `last_message_at`
- `last_message_by_user_type`
- `resolved_at`
- `closed_at`
- `closed_reason`

Add these fields if they are not present in the live database:

- `closed_by_user_id uuid null`
- `closed_by_user_type text null check in ('VENDOR','INTERNAL','SYSTEM')`
- `reopened_at timestamptz null`
- `reopened_by_user_id uuid null`
- `reopened_by_user_type text null check in ('VENDOR','INTERNAL','SYSTEM')`
- `reopened_count integer not null default 0`

Why these belong on `tickets`:

- the header needs them on every ticket detail load
- they avoid expensive event-log reconstruction for common UI reads
- they make filtering and reporting simpler

### 2. `ticket_messages` = thread only

Use `ticket_messages` only for conversation and internal notes.

It should not be the source of lifecycle history because:

- status changes can happen without a user message
- auto-close/system actions are not conversational
- reconstructing close/reopen actions from messages is lossy

### 3. `ticket_events` = canonical detailed history

Use `ticket_events` for the complete audit trail across all ticket lifecycle changes.

Current table is close, but should be extended slightly.

Current columns:

- `event_id`
- `ticket_id`
- `event_type`
- `actor_user_type`
- `actor_user_id`
- `old_value jsonb`
- `new_value jsonb`
- `created_at`

Recommended additions:

- `actor_display_name text null`
- `field_name text null`
- `summary text null`
- `metadata jsonb not null default '{}'::jsonb`

Recommended event types:

- `CREATED`
- `REPLIED`
- `INTERNAL_NOTE_ADDED`
- `STATUS_CHANGED`
- `ASSIGNED`
- `PRIORITY_CHANGED`
- `CLOSED`
- `REOPENED`
- `AUTO_CLOSED`
- `SYSTEM_UPDATED`

Notes:

- keep `CLOSED` and `REOPENED` as explicit first-class events, even if they also imply a status change
- `AUTO_CLOSED` is useful because Mohit wants to know whether the actor was vendor, Axiom, or system
- `metadata` should hold contextual payloads such as reason, source endpoint, linked entity ids, or SLA data

## Minimal schema changes

If the live database already contains `ticket_events`, the smallest useful migration is:

1. Extend `tickets` for reopen/actor summary fields.
2. Extend `ticket_events` for actor display and metadata richness.
3. Add indexes for efficient ticket timeline reads.

Suggested DDL shape:

```sql
alter table public.tickets
  add column if not exists closed_by_user_id uuid,
  add column if not exists closed_by_user_type text,
  add column if not exists reopened_at timestamp with time zone,
  add column if not exists reopened_by_user_id uuid,
  add column if not exists reopened_by_user_type text,
  add column if not exists reopened_count integer not null default 0;

alter table public.tickets
  add constraint tickets_closed_by_user_type_check
    check (closed_by_user_type in ('VENDOR', 'INTERNAL', 'SYSTEM') or closed_by_user_type is null);

alter table public.tickets
  add constraint tickets_reopened_by_user_type_check
    check (reopened_by_user_type in ('VENDOR', 'INTERNAL', 'SYSTEM') or reopened_by_user_type is null);

alter table public.ticket_events
  add column if not exists actor_display_name text,
  add column if not exists field_name text,
  add column if not exists summary text,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create index if not exists idx_ticket_events_ticket_created_desc
  on public.ticket_events (ticket_id, created_at desc);
```

## Header contract

The header should be driven primarily from `tickets`, not computed ad hoc from the message thread.

Recommended header payload:

```json
{
  "status": "CLOSED",
  "created_at": "2026-04-10T09:12:00Z",
  "updated_at": "2026-04-12T16:40:00Z",
  "last_message_at": "2026-04-12T15:48:00Z",
  "closed_at": "2026-04-12T16:40:00Z",
  "closed_by": {
    "user_id": "uuid-or-null",
    "user_type": "INTERNAL",
    "display_name": "Axiom Admin"
  },
  "reopened_at": null,
  "reopened_by": null
}
```

Recommended UI mapping:

- `Created` -> `tickets.created_at`
- `Last Updated` -> `tickets.updated_at`
- `Status` -> `tickets.status`
- `Closed` -> `tickets.closed_at` + `closed_by_*`
- `Reopened` -> `tickets.reopened_at` + `reopened_by_*`

## Write rules

Whenever lifecycle actions occur, update both the snapshot and the audit table in the same transaction.

### Ticket created

- insert into `tickets`
- insert `ticket_events(event_type='CREATED')`

### Public reply

- insert into `ticket_messages`
- update `tickets.last_message_at`
- update `tickets.last_message_by_user_type`
- if status changes, update `tickets.status`
- insert `ticket_events(event_type='REPLIED')`
- if status changes, also insert `ticket_events(event_type='STATUS_CHANGED')`

### Internal note

- insert into `ticket_messages`
- insert `ticket_events(event_type='INTERNAL_NOTE_ADDED')`

### Close

- update `tickets.status = 'CLOSED'`
- update `tickets.closed_at`
- update `tickets.closed_by_user_id`
- update `tickets.closed_by_user_type`
- update `tickets.closed_reason`
- insert `ticket_events(event_type='CLOSED')`

### Reopen

- update `tickets.status = 'WAITING_ON_AXIOM'` or the chosen reopened status
- update `tickets.reopened_at`
- update `tickets.reopened_by_user_id`
- update `tickets.reopened_by_user_type`
- increment `tickets.reopened_count`
- insert `ticket_events(event_type='REOPENED')`

## Important gap in current backend

The live database supports audit/history concepts, but the current backend implementation does not:

- map lifecycle fields in `backend/app/models/ticket.py`
- expose lifecycle fields in `backend/app/schemas/tickets.py`
- persist any rows to `ticket_events`
- set `closed_at` when a vendor closes a ticket
- distinguish who closed or reopened a ticket

So the main task is not introducing a brand-new schema; it is aligning the backend models and service writes with the schema that already exists, then adding the missing close/reopen actor fields.

## Final recommendation

Preferred approach:

1. Keep `tickets` as the lifecycle snapshot for header rendering.
2. Use `ticket_messages` only for the thread.
3. Use `ticket_events` as the canonical audit trail.
4. Add `closed_by_*`, `reopened_*`, and `reopened_count` to `tickets`.
5. Extend `ticket_events` with actor display and metadata fields rather than creating a new generic audit table.

This gives Mohit exactly what he asked for:

- compact lifecycle summary in the header
- full thread for conversation
- full audit history in a separate history section
```

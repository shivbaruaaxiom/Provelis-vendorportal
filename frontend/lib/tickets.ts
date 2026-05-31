export type TicketStatus =
  | 'NEW'
  | 'OPEN'
  | 'WAITING_ON_AXIOM'
  | 'WAITING_ON_VENDOR'
  | 'RESOLVED'
  | 'CLOSED';

export type TicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export type TicketCategory =
  | 'INVOICE_SUBMISSION_HELP'
  | 'INVOICE_STATUS'
  | 'COMPLIANCE_DOCUMENT_ISSUE'
  | 'PO_NOT_FOUND'
  | 'PO_MISMATCH'
  | 'HOURS_DISPUTE'
  | 'RATE_DISPUTE'
  | 'PAYMENT_QUERY'
  | 'TECH_SUPPORT'
  | 'OTHER';

export interface TicketLinkResponse {
  ticket_link_id: string;
  link_type: 'INVOICE' | 'COMPLIANCE_DOCUMENT' | string;
  entity_id: string;
  entity_version_id: string | null;
  label: string | null;
  version_label: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TicketListItem {
  ticket_id: string;
  vendor_id: string;
  vendor_name: string | null;
  created_by_user_id: string | null;
  ticket_number: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  linked_invoice_id: string | null;
  linked_invoice_number: string | null;
  linked_compliance_document_id: string | null;
  linked_compliance_document_label: string | null;
  linked_compliance_document_version_id: string | null;
  linked_compliance_document_version_no: number | null;
  linked_qb_po_id: string | null;
  linked_qb_po_line_id: string | null;
  subject: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  last_message_by_user_type: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  closed_reason: string | null;
  closed_by_user_id: string | null;
  closed_by_user_type: string | null;
  reopened_at: string | null;
  reopened_by_user_id: string | null;
  reopened_by_user_type: string | null;
  reopened_count: number;
  attachment_count: number;
  links: TicketLinkResponse[];
}

export interface TicketActorSummary {
  user_id: string | null;
  user_type: string;
  display_name: string | null;
}

export interface TicketLifecycleSummary {
  created_at: string;
  updated_at: string;
  status: TicketStatus;
  last_updated_at: string | null;
  closed_at: string | null;
  reopened_at: string | null;
  resolved_at: string | null;
  closed_by: TicketActorSummary | null;
  reopened_by: TicketActorSummary | null;
}

export interface TicketEventResponse {
  event_id: string;
  ticket_id: string;
  event_type: string;
  actor_user_type: string;
  actor_user_id: string | null;
  actor_display_name: string | null;
  field_name: string | null;
  summary: string | null;
  old_value: Record<string, unknown> | unknown[] | string | number | boolean | null;
  new_value: Record<string, unknown> | unknown[] | string | number | boolean | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TicketMessageResponse {
  message_id: string;
  ticket_id: string;
  sender_type: 'VENDOR' | 'AXIOM_USER' | 'SYSTEM';
  sender_user_id: string | null;
  sender_display_name: string | null;
  message_text: string;
  created_at: string;
  sender_user_type: string;
  message_type: 'PUBLIC_REPLY' | 'INTERNAL_NOTE' | string;
  is_visible_to_vendor: boolean;
  updated_at: string;
  attachments: TicketAttachmentResponse[];
}

export interface TicketAttachmentResponse {
  attachment_id: string;
  file_name: string;
  content_type: string;
  file_size: number;
  created_at: string;
}

export interface TicketDetailResponse extends TicketListItem {
  attachments: TicketAttachmentResponse[];
  messages: TicketMessageResponse[];
  lifecycle_summary: TicketLifecycleSummary;
  events: TicketEventResponse[];
}

export interface TicketCreateRequest {
  category: TicketCategory;
  priority: TicketPriority;
  subject: string;
}

export interface TicketMessageCreateRequest {
  message_text: string;
}

export interface TicketUpdateRequest {
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assigned_to?: string | null;
}

export const TICKET_STATUS_OPTIONS: TicketStatus[] = [
  'NEW',
  'OPEN',
  'WAITING_ON_AXIOM',
  'WAITING_ON_VENDOR',
  'RESOLVED',
  'CLOSED',
];

export function formatTicketDate(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp;
  }
  return date.toLocaleString();
}

export function getSenderDisplayName(message: TicketMessageResponse) {
  if (message.sender_display_name && message.sender_display_name.trim().length > 0) {
    return message.sender_display_name;
  }
  if (message.sender_type === 'VENDOR') {
    return 'Vendor';
  }
  if (message.sender_type === 'AXIOM_USER') {
    return 'Axiom User';
  }
  return 'System';
}

export function getTicketActorLabel(userType: string | null | undefined) {
  if (userType === 'INTERNAL') {
    return 'Axiom';
  }
  if (userType === 'VENDOR') {
    return 'Vendor';
  }
  if (userType === 'SYSTEM') {
    return 'System';
  }
  return 'Unknown';
}

export function getTicketActorDisplay(
  actor: { display_name?: string | null; user_type?: string | null } | null | undefined
) {
  if (!actor) {
    return 'Unknown';
  }
  const actorLabel = getTicketActorLabel(actor.user_type);
  if (actor.display_name && actor.display_name.trim().length > 0) {
    return `${actor.display_name} (${actorLabel})`;
  }
  return actorLabel;
}

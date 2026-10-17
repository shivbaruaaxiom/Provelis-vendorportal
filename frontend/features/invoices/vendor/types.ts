export interface VendorInvoiceStatusItem {
  invoice_id: string;
  vendor_invoice_number: string;
  period_label: string | null;
  invoice_date: string | null;
  submitted_at: string | null;
  amount: string | number | null;
  status: string;
  qb_bill_id?: string | null;
  released_amount?: string | number | null;
  paid_amount?: string | number | null;
  note: string | null;
  line_count: number;
  worker_names: string | null;
  total_hours: string | number | null;
  file_count: number;
  week_range: string | null;
  linked_ticket_id?: string | null;
  linked_ticket_number?: string | null;
  linked_ticket_status?: string | null;
}

export interface VendorInvoiceDetailLineItem {
  invoice_line_id: string;
  worker_id: string | null;
  candidate_name: string | null;
  week_start: string | null;
  week_end: string | null;
  hours_billed: string | number;
  pay_rate: string | number;
  line_amount: string | number;
  match_status: string;
  match_reason_code: string | null;
}

export interface InvoiceLifecycleEventItem {
  event_type: string;
  title: string;
  detail: string | null;
  event_at: string;
  is_internal_only: boolean;
}

export type PaymentTimelineStageState =
  | 'completed'
  | 'current'
  | 'upcoming'
  | 'blocked';

export interface PaymentTimelineStage {
  key: string;
  label: string;
  state: PaymentTimelineStageState;
  occurred_at: string | null;
}

export interface VendorInvoiceDetailItem {
  invoice_id: string;
  vendor_invoice_number: string;
  period_label: string | null;
  invoice_date: string | null;
  submitted_at: string | null;
  validated_at: string | null;
  approved_at: string | null;
  amount: string | number | null;
  status: string;
  qb_bill_id?: string | null;
  note: string | null;
  line_count: number;
  worker_names: string | null;
  total_hours: string | number | null;
  file_count: number;
  week_range: string | null;
  linked_ticket_id?: string | null;
  linked_ticket_number?: string | null;
  linked_ticket_status?: string | null;
  can_resubmit: boolean;
  payment_timeline: PaymentTimelineStage[];
  lifecycle_events: InvoiceLifecycleEventItem[];
  lines: VendorInvoiceDetailLineItem[];
}

export interface VendorInvoiceFileItem {
  file_id: string;
  file_name: string;
  content_type: string | null;
  file_size_bytes: number | null;
  attachment_type: string;
  uploaded_at: string;
}

export interface VendorBillingPeriodOption {
  billing_period_id: string;
  billing_frequency: string;
  period_label: string;
  period_year: number;
  period_sequence: number;
  period_start: string;
  period_end: string;
  scheduled_pay_date: string | null;
}

export interface VendorBillingWeek {
  id: string;
  qb_po_line_id: string | null;
  week_start: string;
  week_end: string;
  pay_rate: string | number | null;
  expected_amount: string | number | null;
}

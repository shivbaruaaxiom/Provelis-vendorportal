import 'server-only';

import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';
export {
  formatInvoiceAmount,
  formatInvoiceStatusDate,
  formatVendorInvoiceStatus,
  mapVendorInvoiceStatusTone,
} from '@/lib/vendor-invoice-status';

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

interface VendorInvoiceStatusListResponse {
  invoices: VendorInvoiceStatusItem[];
}

export interface VendorInvoiceStatusResult {
  error: string | null;
  invoices: VendorInvoiceStatusItem[];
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
  lifecycle_events: InvoiceLifecycleEventItem[];
  lines: VendorInvoiceDetailLineItem[];
}

export interface VendorInvoiceDetailResult {
  error: string | null;
  invoice: VendorInvoiceDetailItem | null;
}

export async function loadVendorInvoiceStatuses(): Promise<VendorInvoiceStatusResult> {
  const token = await requireAuthToken('/vendor/invoice-status');

  const response = await fetchBackendFromServer('/api/v1/vendor/invoices/status', undefined, token);
  redirectIfUnauthorizedResponse(response, '/vendor/invoice-status');
  if (!response.ok) {
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const rawBody = (await response.text()).trim();
    let message: string | null = null;

    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        const payload = JSON.parse(rawBody) as { detail?: string };
        if (typeof payload.detail === 'string' && payload.detail.trim().length > 0) {
          message = payload.detail;
        }
      } catch {
        message = null;
      }
    }

    if (!message && rawBody.length > 0) {
      message = rawBody;
    }

    return {
      error: message || 'Failed to load invoice statuses.',
      invoices: [],
    };
  }

  const payload = (await response.json()) as VendorInvoiceStatusListResponse;
  return { error: null, invoices: payload.invoices };
}

export async function loadVendorInvoiceDetail(
  invoiceId: string
): Promise<VendorInvoiceDetailResult> {
  const nextPath = `/vendor/invoice-status/${encodeURIComponent(invoiceId)}`;
  const token = await requireAuthToken(nextPath);

  const response = await fetchBackendFromServer(
    `/api/v1/vendor/invoices/${encodeURIComponent(invoiceId)}`,
    undefined,
    token
  );
  redirectIfUnauthorizedResponse(response, nextPath);
  if (!response.ok) {
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const rawBody = (await response.text()).trim();
    let message: string | null = null;

    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        const payload = JSON.parse(rawBody) as { detail?: string };
        if (typeof payload.detail === 'string' && payload.detail.trim().length > 0) {
          message = payload.detail;
        }
      } catch {
        message = null;
      }
    }

    if (!message && rawBody.length > 0) {
      message = rawBody;
    }

    return {
      error: message || 'Failed to load invoice detail.',
      invoice: null,
    };
  }

  const payload = (await response.json()) as VendorInvoiceDetailItem;
  return { error: null, invoice: payload };
}

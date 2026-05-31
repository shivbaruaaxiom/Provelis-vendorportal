export interface VendorOpenWeekItem {
  qb_po_line_id: string;
  qb_po_id: string;
  po_number: string | null;
  assignment_id: string | null;
  worker_id: string | null;
  client_id: string | null;
  candidate_name: string | null;
  client_name: string | null;
  week_start: string | null;
  week_end: string | null;
  hours_authorized: string | number | null;
  pay_rate: string | number | null;
  expected_amount: string | number | null;
  billed_amount: string | number | null;
  remaining_amount: string | number | null;
  line_status: string;
}

export interface VendorWorkerItem {
  worker_id: string;
  external_worker_id: string | null;
  display_name: string;
  default_pay_rate: string | number | null;
  currency_code: string | null;
}

export function formatWorkspaceDate(value: string | null) {
  if (!value) {
    return 'N/A';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString();
}

export function formatMoney(value: string | number | null) {
  if (value === null || value === undefined) {
    return 'N/A';
  }
  const numeric = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(numeric)) {
    return String(value);
  }
  return `$${numeric.toLocaleString()}`;
}

export function formatNumber(value: string | number | null) {
  if (value === null || value === undefined) {
    return 'N/A';
  }
  const numeric = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(numeric)) {
    return String(value);
  }
  return Number.isInteger(numeric) ? numeric.toString() : numeric.toFixed(2);
}

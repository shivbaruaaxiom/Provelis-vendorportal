import 'server-only';

import {
  fetchBackendFromServer,
  readBackendError,
} from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';
import { type TicketListItem } from '@/lib/tickets';
import { type VendorWorkerItem } from '@/lib/vendor-workspace-shared';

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

export interface VendorNotificationItem {
  notification_id: string;
  notification_type: string;
  entity_type: string | null;
  entity_id: string | null;
  route_path?: string | null;
  title: string;
  detail: string;
  is_read: boolean;
  created_at: string;
}

async function loadVendorPayload<T>(path: string, empty: T) {
  const token = await requireAuthToken();

  const response = await fetchBackendFromServer(path, undefined, token);
  redirectIfUnauthorizedResponse(response);
  if (!response.ok) {
    return {
      error: await readBackendError(response, 'Failed to load vendor workspace data.'),
      data: empty,
    };
  }

  return { error: null, data: (await response.json()) as T };
}

function toNumeric(value: string | number | null | undefined) {
  if (value === null || value === undefined) {
    return null;
  }
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isNaN(numeric) ? null : numeric;
}

export function isValidOpenWeek(line: VendorOpenWeekItem) {
  const validStatuses = new Set(['OPEN', 'PARTIALLY_BILLED']);
  const hoursAuthorized = toNumeric(line.hours_authorized);
  const payRate = toNumeric(line.pay_rate);
  const billableAmount = toNumeric(line.remaining_amount ?? line.expected_amount);

  return (
    validStatuses.has(line.line_status) &&
    !!line.week_start &&
    !!line.week_end &&
    (hoursAuthorized ?? 0) > 0 &&
    (payRate ?? 0) > 0 &&
    (billableAmount ?? 0) > 0
  );
}

export async function loadVendorOpenWeeks() {
  const result = await loadVendorPayload<{ open_weeks: VendorOpenWeekItem[] }>(
    '/api/v1/vendor/open-weeks',
    { open_weeks: [] }
  );
  return {
    error: result.error,
    openWeeks: result.data.open_weeks.filter(isValidOpenWeek),
  };
}

export async function loadVendorWorkers() {
  const result = await loadVendorPayload<{ workers: VendorWorkerItem[] }>(
    '/api/v1/vendor/workers',
    { workers: [] }
  );
  return { error: result.error, workers: result.data.workers };
}

export async function loadVendorNotifications() {
  const result = await loadVendorPayload<{ notifications: VendorNotificationItem[] }>(
    '/api/v1/vendor/notifications',
    { notifications: [] }
  );
  return { error: result.error, notifications: result.data.notifications };
}

export async function loadVendorTickets() {
  const result = await loadVendorPayload<TicketListItem[]>('/api/v1/vendor/tickets', []);
  return { error: result.error, tickets: result.data };
}

export interface VendorOnboardingStep {
  key: string;
  title: string;
  description: string;
  complete: boolean;
  action_label: string;
  action_href: string;
}

export interface VendorOnboardingData {
  dismissed: boolean;
  all_complete: boolean;
  completed_count: number;
  total_count: number;
  steps: VendorOnboardingStep[];
}

export async function loadVendorOnboarding() {
  const result = await loadVendorPayload<VendorOnboardingData>('/api/v1/vendor/onboarding', {
    dismissed: false,
    all_complete: false,
    completed_count: 0,
    total_count: 0,
    steps: [],
  });
  return { error: result.error, onboarding: result.data };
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

export function formatWorkspaceDateTime(value: string | null) {
  if (!value) {
    return 'N/A';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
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

export function formatTicketCategory(category: string) {
  return category
    .split('_')
    .map((part) => `${part.charAt(0)}${part.slice(1).toLowerCase()}`)
    .join(' ');
}

export function formatTicketStatus(status: string) {
  return status
    .split('_')
    .map((part) => `${part.charAt(0)}${part.slice(1).toLowerCase()}`)
    .join(' ');
}

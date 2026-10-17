import 'server-only';

import { fetchBackendFromServer, readBackendError } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

export interface BillAddress {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
}

export interface VendorAccount {
  vendor_id: string;
  vendor_name: string | null;
  bill_address: BillAddress;
  payment_terms_text: string | null;
  has_pending_bill_address_request: boolean;
  linked_to_quickbooks: boolean;
}

export interface VendorChangeRequestItem {
  change_request_id: string;
  vendor_id: string;
  vendor_name: string | null;
  request_type: string;
  status: string;
  current_value: Record<string, string | null> | null;
  proposed_value: Record<string, string | null>;
  requested_by_name: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  requested_at: string;
  reviewed_at: string | null;
}

async function loadPayload<T>(path: string, empty: T) {
  const token = await requireAuthToken();
  const response = await fetchBackendFromServer(path, undefined, token);
  redirectIfUnauthorizedResponse(response);
  if (!response.ok) {
    return {
      error: await readBackendError(response, 'Failed to load account data.'),
      data: empty,
    };
  }
  return { error: null, data: (await response.json()) as T };
}

const EMPTY_ACCOUNT: VendorAccount = {
  vendor_id: '',
  vendor_name: null,
  bill_address: {
    line1: null,
    line2: null,
    city: null,
    state: null,
    postal_code: null,
    country: null,
  },
  payment_terms_text: null,
  has_pending_bill_address_request: false,
  linked_to_quickbooks: false,
};

export async function loadVendorAccount() {
  const result = await loadPayload<VendorAccount>('/api/v1/vendor/account', EMPTY_ACCOUNT);
  return { error: result.error, account: result.data };
}

export async function loadVendorChangeRequests() {
  const result = await loadPayload<{ requests: VendorChangeRequestItem[] }>(
    '/api/v1/vendor/account/change-requests',
    { requests: [] }
  );
  return { error: result.error, requests: result.data.requests };
}

export async function loadAxiomPendingChangeRequests() {
  const result = await loadPayload<{ requests: VendorChangeRequestItem[] }>(
    '/api/v1/axiom/vendor-change-requests',
    { requests: [] }
  );
  return { error: result.error, requests: result.data.requests };
}

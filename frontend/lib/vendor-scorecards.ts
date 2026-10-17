import 'server-only';

import { fetchBackendFromServer, readBackendError } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

export interface VendorScorecardUser {
  user_id: string;
  full_name: string | null;
  email: string;
  role: string;
  is_active: boolean;
}

export interface VendorScorecard {
  vendor_id: string;
  vendor_name: string | null;
  status: string;
  users: VendorScorecardUser[];
  user_count: number;
  total_invoices: number;
  invoices_with_exceptions: number;
  invoice_accuracy_rate: number | null;
  required_documents: number;
  approved_documents: number;
  compliance_issues: number;
  pending_documents: number;
  compliance_health_rate: number | null;
  candidate_count: number;
  overall_score: number | null;
}

export async function loadVendorScorecards() {
  const token = await requireAuthToken();
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/vendor-scorecards',
    undefined,
    token
  );
  redirectIfUnauthorizedResponse(response);
  if (!response.ok) {
    return {
      error: await readBackendError(response, 'Failed to load vendor scorecards.'),
      scorecards: [] as VendorScorecard[],
    };
  }
  const data = (await response.json()) as { scorecards: VendorScorecard[] };
  return { error: null, scorecards: data.scorecards };
}

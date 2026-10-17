import { VendorOutreachWorkbench } from '@/components/axiom/sourcing/vendor-outreach-workbench';
import { type OutreachLogResponse } from '@/features/sourcing/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

const EMPTY: OutreachLogResponse = {
  items: [],
  total: 0,
  sent: 0,
  failed: 0,
  skipped: 0,
  vendors_contacted: 0,
};

async function loadOutreach(): Promise<OutreachLogResponse> {
  const token = await requireAuthToken('/axiom/sourcing/outreach');
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/outreach',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/outreach');
  const rawBody = (await response.text()).trim();
  if (!response.ok || !rawBody) return EMPTY;
  try {
    return JSON.parse(rawBody) as OutreachLogResponse;
  } catch {
    return EMPTY;
  }
}

export default async function VendorOutreachPage() {
  const initial = await loadOutreach();

  return <VendorOutreachWorkbench initialData={initial} />;
}

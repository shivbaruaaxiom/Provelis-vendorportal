import { SourcingQueueWorkbench } from '@/components/axiom/sourcing/sourcing-queue-workbench';
import { type SourcingQueueResponse } from '@/features/jobdiva/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

const EMPTY: SourcingQueueResponse = {
  items: [],
  summary: { total: 0, awaiting_outreach: 0, outreach_sent: 0 },
};

async function loadQueue(): Promise<SourcingQueueResponse> {
  const token = await requireAuthToken('/axiom/sourcing/queue');
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/queue',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/queue');
  const rawBody = (await response.text()).trim();
  if (!response.ok || !rawBody) return EMPTY;
  try {
    return JSON.parse(rawBody) as SourcingQueueResponse;
  } catch {
    return EMPTY;
  }
}

export default async function SourcingQueuePage() {
  const initial = await loadQueue();

  return <SourcingQueueWorkbench initialData={initial} />;
}

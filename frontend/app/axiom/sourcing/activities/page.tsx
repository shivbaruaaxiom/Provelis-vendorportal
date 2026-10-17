import { SourcingActivitiesWorkbench } from '@/components/axiom/sourcing/sourcing-activities-workbench';
import { type ActivityListResponse } from '@/features/jobdiva/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

const EMPTY: ActivityListResponse = { activities: [], total: 0, stage_counts: [] };

async function loadInitialActivities(): Promise<{
  data: ActivityListResponse;
  error: string | null;
}> {
  const token = await requireAuthToken('/axiom/sourcing/activities');

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/activities',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/activities');

  const rawBody = (await response.text()).trim();
  if (!response.ok) {
    let message = 'Failed to load sourcing activities.';
    try {
      const payload = JSON.parse(rawBody) as { detail?: string };
      message = payload.detail?.trim() || message;
    } catch {
      message = rawBody || message;
    }
    return { data: EMPTY, error: message };
  }

  if (!rawBody) {
    return { data: EMPTY, error: null };
  }

  try {
    return { data: JSON.parse(rawBody) as ActivityListResponse, error: null };
  } catch {
    return { data: EMPTY, error: 'Failed to parse sourcing activities.' };
  }
}

export default async function SourcingActivitiesPage() {
  const initial = await loadInitialActivities();

  return (
    <SourcingActivitiesWorkbench initialData={initial.data} initialError={initial.error} />
  );
}

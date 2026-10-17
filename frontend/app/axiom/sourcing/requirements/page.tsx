import { SourcingRequirementsWorkbench } from '@/components/axiom/sourcing/sourcing-requirements-workbench';
import { type JobRequirementListResponse } from '@/features/jobdiva/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

const EMPTY: JobRequirementListResponse = {
  requirements: [],
  summary: { total: 0, total_openings: 0, total_fills: 0, underfilled: 0 },
};

async function loadInitialRequirements(): Promise<{
  data: JobRequirementListResponse;
  error: string | null;
}> {
  const token = await requireAuthToken('/axiom/sourcing/requirements');

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/requirements',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/requirements');

  const rawBody = (await response.text()).trim();
  if (!response.ok) {
    let message = 'Failed to load job requirements.';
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
    return { data: JSON.parse(rawBody) as JobRequirementListResponse, error: null };
  } catch {
    return { data: EMPTY, error: 'Failed to parse job requirements.' };
  }
}

export default async function SourcingRequirementsPage() {
  const initial = await loadInitialRequirements();

  return (
    <SourcingRequirementsWorkbench initialData={initial.data} initialError={initial.error} />
  );
}

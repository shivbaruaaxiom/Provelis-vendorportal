import { SurveyWorkbench } from '@/components/axiom/sourcing/survey-workbench';
import { type SurveyStatus } from '@/features/surveys/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

async function loadStatus(): Promise<SurveyStatus | null> {
  const token = await requireAuthToken('/axiom/sourcing/survey');
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/survey',
    { method: 'GET' },
    token,
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/survey');
  const rawBody = (await response.text()).trim();
  if (!response.ok || !rawBody) return null;
  try {
    return JSON.parse(rawBody) as SurveyStatus;
  } catch {
    return null;
  }
}

export default async function VendorSurveyPage() {
  const initial = await loadStatus();
  return <SurveyWorkbench initialData={initial ?? undefined} />;
}

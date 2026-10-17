import { SubmissionsWorkbench } from '@/components/axiom/sourcing/submissions-workbench';
import { type SubmissionListResponse } from '@/features/sourcing/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

const EMPTY: SubmissionListResponse = {
  items: [],
  total: 0,
  new_count: 0,
  in_review_count: 0,
  pushed_count: 0,
  rejected_count: 0,
};

async function loadSubmissions(): Promise<SubmissionListResponse> {
  const token = await requireAuthToken('/axiom/sourcing/submissions');
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/submissions',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/submissions');
  const rawBody = (await response.text()).trim();
  if (!response.ok || !rawBody) return EMPTY;
  try {
    return JSON.parse(rawBody) as SubmissionListResponse;
  } catch {
    return EMPTY;
  }
}

export default async function VendorSubmissionsPage() {
  const initial = await loadSubmissions();

  return <SubmissionsWorkbench initialData={initial} />;
}

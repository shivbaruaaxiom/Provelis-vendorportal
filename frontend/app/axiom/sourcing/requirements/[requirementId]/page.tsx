import { SourcingRequirementDetail } from '@/components/axiom/sourcing/sourcing-requirement-detail';
import { type JobRequirementDetail } from '@/features/jobdiva/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

interface PageProps {
  params: Promise<{ requirementId: string }>;
}

async function loadDetail(
  requirementId: string
): Promise<{ data: JobRequirementDetail | null; error: string | null }> {
  const path = `/axiom/sourcing/requirements/${requirementId}`;
  const token = await requireAuthToken(path);

  const response = await fetchBackendFromServer(
    `/api/v1/axiom/sourcing/requirements/${encodeURIComponent(requirementId)}`,
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, path);

  const rawBody = (await response.text()).trim();
  if (!response.ok) {
    let message = 'Failed to load job requirement.';
    try {
      const payload = JSON.parse(rawBody) as { detail?: string };
      message = payload.detail?.trim() || message;
    } catch {
      message = rawBody || message;
    }
    return { data: null, error: message };
  }

  try {
    return { data: JSON.parse(rawBody) as JobRequirementDetail, error: null };
  } catch {
    return { data: null, error: 'Failed to parse job requirement.' };
  }
}

export default async function SourcingRequirementDetailPage({ params }: PageProps) {
  const { requirementId } = await params;
  const { data, error } = await loadDetail(requirementId);

  return (
    <SourcingRequirementDetail
      requirementId={requirementId}
      initialData={data ?? undefined}
      initialError={error}
    />
  );
}

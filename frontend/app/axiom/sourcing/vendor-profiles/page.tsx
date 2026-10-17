import { VendorProfilesWorkbench } from '@/components/axiom/sourcing/vendor-profiles-workbench';
import { type VendorProfile } from '@/features/sourcing/axiom/types';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

async function loadProfiles(): Promise<VendorProfile[]> {
  const token = await requireAuthToken('/axiom/sourcing/vendor-profiles');
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/vendor-profiles',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/sourcing/vendor-profiles');
  const rawBody = (await response.text()).trim();
  if (!response.ok || !rawBody) return [];
  try {
    return (JSON.parse(rawBody) as { profiles?: VendorProfile[] }).profiles ?? [];
  } catch {
    return [];
  }
}

export default async function VendorProfilesPage() {
  const profiles = await loadProfiles();

  return <VendorProfilesWorkbench initialData={profiles} />;
}

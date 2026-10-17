import { AxiomChangeRequestsClient } from '@/features/account/axiom/components/axiom-change-requests-client';
import { loadAxiomPendingChangeRequests } from '@/lib/account-changes';

export default async function AxiomVendorChangeRequestsPage() {
  const { requests, error } = await loadAxiomPendingChangeRequests();
  return <AxiomChangeRequestsClient requests={requests} loadError={error} />;
}

import { apiClient } from '@/lib/api/http-client';
import { type AxiomVendorWorkerSummary } from '@/features/vendors/axiom/types';

interface AxiomVendorWorkersResponse {
  workers: AxiomVendorWorkerSummary[];
}

export async function listAxiomVendorWorkers(vendorId: string) {
  const response = await apiClient.get<AxiomVendorWorkersResponse>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/workers`,
    undefined,
    'Failed to load vendor workers.'
  );

  return response.workers;
}

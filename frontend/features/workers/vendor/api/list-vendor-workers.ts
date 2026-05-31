import { apiClient } from '@/lib/api/http-client';
import { type VendorWorkerItem } from '@/features/workers/vendor/types';

interface VendorWorkersResponse {
  workers: VendorWorkerItem[];
}

export async function listVendorWorkers() {
  const response = await apiClient.get<VendorWorkersResponse>(
    '/api/vendor/workers',
    undefined,
    'Failed to load candidates.'
  );

  return response.workers;
}

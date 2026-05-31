import { apiClient } from '@/lib/api/http-client';
import { type AxiomVendorDetail } from '@/features/vendors/axiom/types';

export function getAxiomVendor(vendorId: string) {
  return apiClient.get<AxiomVendorDetail>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}`,
    undefined,
    'Failed to load vendor.'
  );
}

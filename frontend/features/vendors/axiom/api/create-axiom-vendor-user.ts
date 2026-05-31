import { apiClient } from '@/lib/api/http-client';
import {
  type VendorUserCreateRequest,
  type VendorUserSummary,
} from '@/features/vendors/axiom/types';

export function createAxiomVendorUser(vendorId: string, payload: VendorUserCreateRequest) {
  return apiClient.post<VendorUserSummary>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/users`,
    JSON.stringify(payload),
    undefined,
    'Failed to create vendor user.'
  );
}

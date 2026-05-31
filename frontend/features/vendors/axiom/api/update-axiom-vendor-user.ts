import { apiClient } from '@/lib/api/http-client';
import {
  type VendorUserSummary,
  type VendorUserUpdateRequest,
} from '@/features/vendors/axiom/types';

export function updateAxiomVendorUser(
  vendorId: string,
  userId: string,
  payload: VendorUserUpdateRequest
) {
  return apiClient.patch<VendorUserSummary>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/users/${encodeURIComponent(userId)}`,
    JSON.stringify(payload),
    undefined,
    'Failed to update vendor user.'
  );
}

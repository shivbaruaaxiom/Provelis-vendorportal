import { apiClient } from '@/lib/api/http-client';
import {
  type VendorProfile,
  type VendorProfileListResponse,
  type VendorProfileUpdateRequest,
} from '@/features/sourcing/axiom/types';

export async function listVendorProfiles() {
  const res = await apiClient.get<VendorProfileListResponse>(
    '/api/axiom/sourcing/vendor-profiles',
    undefined,
    'Failed to load vendor profiles.'
  );
  return res.profiles;
}

export function updateVendorProfile(vendorId: string, payload: VendorProfileUpdateRequest) {
  return apiClient.patch<VendorProfile>(
    `/api/axiom/sourcing/vendor-profiles/${encodeURIComponent(vendorId)}`,
    JSON.stringify(payload),
    undefined,
    'Failed to update vendor profile.'
  );
}

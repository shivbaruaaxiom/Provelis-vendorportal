import { apiClient } from '@/lib/api/http-client';
import { type VendorInviteGenerateResponse } from '@/features/vendors/axiom/types';

interface GenerateInvitePayload {
  setup_base_url: string;
}

export function generateAxiomVendorUserInvite(
  vendorId: string,
  userId: string,
  payload: GenerateInvitePayload
) {
  return apiClient.post<VendorInviteGenerateResponse>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/users/${encodeURIComponent(userId)}/invite`,
    JSON.stringify(payload),
    undefined,
    'Failed to generate invite.'
  );
}

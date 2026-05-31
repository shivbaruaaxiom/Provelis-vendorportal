import { apiClient } from '@/lib/api/http-client';

export function deactivateAxiomVendorUser(vendorId: string, userId: string) {
  return apiClient.delete<null>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/users/${encodeURIComponent(userId)}`,
    undefined,
    'Failed to deactivate vendor user.'
  );
}

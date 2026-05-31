import { apiClient } from '@/lib/api/http-client';
import { type ComplianceListResponse } from '@/features/vendors/axiom/types';

export function listAxiomVendorComplianceDocuments(vendorId: string) {
  return apiClient.get<ComplianceListResponse>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/compliance-documents`,
    undefined,
    'Failed to load compliance documents.'
  );
}

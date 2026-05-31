import { apiClient } from '@/lib/api/http-client';
import { type ComplianceEligibilityResponse } from '@/features/vendors/axiom/types';

export function getAxiomVendorComplianceEligibility(vendorId: string) {
  return apiClient.get<ComplianceEligibilityResponse>(
    `/api/axiom/vendors/${encodeURIComponent(vendorId)}/compliance-documents/eligibility`,
    undefined,
    'Failed to load compliance eligibility.'
  );
}

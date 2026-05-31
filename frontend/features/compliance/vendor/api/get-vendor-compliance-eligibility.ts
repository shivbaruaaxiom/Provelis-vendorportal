import { apiClient } from '@/lib/api/http-client';
import { type ComplianceEligibilityResponse } from '@/features/compliance/vendor/types';

export function getVendorComplianceEligibility() {
  return apiClient.get<ComplianceEligibilityResponse>(
    '/api/vendor/compliance-documents/eligibility',
    undefined,
    'Unable to verify compliance document status.'
  );
}

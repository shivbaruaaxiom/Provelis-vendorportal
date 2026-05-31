import { apiClient } from '@/lib/api/http-client';
import { type ComplianceDocumentListResponse } from '@/features/compliance/vendor/types';

export function listVendorComplianceDocuments() {
  return apiClient.get<ComplianceDocumentListResponse>(
    '/api/vendor/compliance-documents',
    undefined,
    'Failed to load compliance documents.'
  );
}

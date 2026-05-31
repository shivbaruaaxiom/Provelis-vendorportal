import { apiClient } from '@/lib/api/http-client';
import {
  type ComplianceDocumentReviewResponse,
  type UploadVendorComplianceDocumentInput,
} from '@/features/compliance/vendor/types';

export function uploadVendorComplianceDocument(input: UploadVendorComplianceDocumentInput) {
  const form = new FormData();
  form.set('document_type', input.documentType);
  if (input.label) form.set('label', input.label);
  if (input.description) form.set('description', input.description);
  if (input.expiresAt) form.set('expires_at', input.expiresAt);
  form.set('file', input.file);

  return apiClient.post<ComplianceDocumentReviewResponse>(
    '/api/vendor/compliance-documents',
    form,
    undefined,
    'Failed to submit compliance document.'
  );
}

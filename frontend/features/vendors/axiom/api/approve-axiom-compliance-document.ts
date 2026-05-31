import { apiClient } from '@/lib/api/http-client';
import { type ReviewActionResponse } from '@/features/vendors/axiom/types';

interface ApproveComplianceDocumentPayload {
  review_note: string;
}

export function approveAxiomComplianceDocument(
  documentId: string,
  payload: ApproveComplianceDocumentPayload
) {
  return apiClient.post<ReviewActionResponse>(
    `/api/axiom/compliance-documents/${encodeURIComponent(documentId)}/approve`,
    JSON.stringify(payload),
    undefined,
    'Failed to approve document.'
  );
}

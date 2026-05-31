import { apiClient } from '@/lib/api/http-client';
import { type ReviewActionResponse } from '@/features/vendors/axiom/types';

interface RejectComplianceDocumentPayload {
  rejection_reason: string;
}

export function rejectAxiomComplianceDocument(
  documentId: string,
  payload: RejectComplianceDocumentPayload
) {
  return apiClient.post<ReviewActionResponse>(
    `/api/axiom/compliance-documents/${encodeURIComponent(documentId)}/reject`,
    JSON.stringify(payload),
    undefined,
    'Failed to reject document.'
  );
}

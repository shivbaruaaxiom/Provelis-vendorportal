'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { approveAxiomComplianceDocument } from '@/features/vendors/axiom/api/approve-axiom-compliance-document';
import { invalidateAxiomVendorCompliance } from '@/features/vendors/axiom/invalidation';

interface ApproveVariables {
  documentId: string;
  reviewNote: string;
}

export function useApproveAxiomComplianceDocument(vendorId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ documentId, reviewNote }: ApproveVariables) =>
      approveAxiomComplianceDocument(documentId, { review_note: reviewNote }),
    onSuccess: async () => {
      await invalidateAxiomVendorCompliance(queryClient, vendorId);
    },
  });
}

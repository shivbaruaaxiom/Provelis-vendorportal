'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { rejectAxiomComplianceDocument } from '@/features/vendors/axiom/api/reject-axiom-compliance-document';
import { invalidateAxiomVendorCompliance } from '@/features/vendors/axiom/invalidation';

interface RejectVariables {
  documentId: string;
  rejectionReason: string;
}

export function useRejectAxiomComplianceDocument(vendorId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ documentId, rejectionReason }: RejectVariables) =>
      rejectAxiomComplianceDocument(documentId, { rejection_reason: rejectionReason }),
    onSuccess: async () => {
      await invalidateAxiomVendorCompliance(queryClient, vendorId);
    },
  });
}

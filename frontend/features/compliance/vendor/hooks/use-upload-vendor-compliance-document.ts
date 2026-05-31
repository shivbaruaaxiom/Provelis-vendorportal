'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { uploadVendorComplianceDocument } from '@/features/compliance/vendor/api/upload-vendor-compliance-document';
import { vendorComplianceKeys } from '@/features/compliance/vendor/query-keys';

export function useUploadVendorComplianceDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: uploadVendorComplianceDocument,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: vendorComplianceKeys.documents() }),
        queryClient.invalidateQueries({ queryKey: vendorComplianceKeys.eligibility() }),
      ]);
    },
  });
}

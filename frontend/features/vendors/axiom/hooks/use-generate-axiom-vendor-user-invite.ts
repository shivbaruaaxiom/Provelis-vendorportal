'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { generateAxiomVendorUserInvite } from '@/features/vendors/axiom/api/generate-axiom-vendor-user-invite';
import {
  invalidateAxiomVendorDetail,
  invalidateAxiomVendorList,
} from '@/features/vendors/axiom/invalidation';

interface GenerateInviteVariables {
  setupBaseUrl: string;
}

export function useGenerateAxiomVendorUserInvite(vendorId: string, userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ setupBaseUrl }: GenerateInviteVariables) =>
      generateAxiomVendorUserInvite(vendorId, userId, {
        setup_base_url: setupBaseUrl,
      }),
    onSuccess: async () => {
      await Promise.all([
        invalidateAxiomVendorDetail(queryClient, vendorId),
        invalidateAxiomVendorList(queryClient),
      ]);
    },
  });
}

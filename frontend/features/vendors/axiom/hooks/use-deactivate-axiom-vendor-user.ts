'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deactivateAxiomVendorUser } from '@/features/vendors/axiom/api/deactivate-axiom-vendor-user';
import {
  deactivateVendorUserInDetail,
  invalidateAxiomVendorDetail,
  invalidateAxiomVendorList,
} from '@/features/vendors/axiom/invalidation';

export function useDeactivateAxiomVendorUser(vendorId: string, userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => deactivateAxiomVendorUser(vendorId, userId),
    onSuccess: async () => {
      deactivateVendorUserInDetail(queryClient, vendorId, userId);
      await Promise.all([
        invalidateAxiomVendorDetail(queryClient, vendorId),
        invalidateAxiomVendorList(queryClient),
      ]);
    },
  });
}

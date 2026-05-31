'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateAxiomVendorUser } from '@/features/vendors/axiom/api/update-axiom-vendor-user';
import {
  invalidateAxiomVendorList,
  upsertVendorUserInDetail,
} from '@/features/vendors/axiom/invalidation';
import { type VendorUserUpdateRequest } from '@/features/vendors/axiom/types';

export function useUpdateAxiomVendorUser(vendorId: string, userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: VendorUserUpdateRequest) =>
      updateAxiomVendorUser(vendorId, userId, payload),
    onSuccess: async (user) => {
      upsertVendorUserInDetail(queryClient, vendorId, user);
      await invalidateAxiomVendorList(queryClient);
    },
  });
}

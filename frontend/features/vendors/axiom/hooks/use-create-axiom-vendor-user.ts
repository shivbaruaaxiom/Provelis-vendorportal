'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createAxiomVendorUser } from '@/features/vendors/axiom/api/create-axiom-vendor-user';
import {
  invalidateAxiomVendorList,
  upsertVendorUserInDetail,
} from '@/features/vendors/axiom/invalidation';
import { type VendorUserCreateRequest } from '@/features/vendors/axiom/types';

export function useCreateAxiomVendorUser(vendorId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: VendorUserCreateRequest) => createAxiomVendorUser(vendorId, payload),
    onSuccess: async (user) => {
      upsertVendorUserInDetail(queryClient, vendorId, user);
      await invalidateAxiomVendorList(queryClient);
    },
  });
}

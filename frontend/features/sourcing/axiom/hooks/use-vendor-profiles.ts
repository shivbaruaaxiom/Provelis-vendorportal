'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  listVendorProfiles,
  updateVendorProfile,
} from '@/features/sourcing/axiom/api/vendor-profiles';
import { vendorProfileKeys } from '@/features/sourcing/axiom/query-keys';
import {
  type VendorProfile,
  type VendorProfileUpdateRequest,
} from '@/features/sourcing/axiom/types';

export function useVendorProfiles(initialData?: VendorProfile[]) {
  return useQuery({
    queryKey: vendorProfileKeys.list(),
    queryFn: listVendorProfiles,
    initialData,
    staleTime: 60 * 1000,
  });
}

export function useUpdateVendorProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      vendorId,
      payload,
    }: {
      vendorId: string;
      payload: VendorProfileUpdateRequest;
    }) => updateVendorProfile(vendorId, payload),
    onSuccess: async (updated: VendorProfile) => {
      toast.success(`Updated profile for ${updated.vendor_name}.`);
      await queryClient.invalidateQueries({ queryKey: vendorProfileKeys.list() });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to update profile.');
    },
  });
}

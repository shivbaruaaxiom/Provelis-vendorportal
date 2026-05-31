'use client';

import { useQuery } from '@tanstack/react-query';
import { getAxiomVendor } from '@/features/vendors/axiom/api/get-axiom-vendor';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';
import { type AxiomVendorDetail } from '@/features/vendors/axiom/types';

export function useAxiomVendorDetail(
  vendorId: string | null | undefined,
  initialData?: AxiomVendorDetail | null
) {
  const resolvedVendorId = vendorId ?? 'none';

  return useQuery({
    queryKey: axiomVendorKeys.detail(resolvedVendorId),
    queryFn: () => getAxiomVendor(resolvedVendorId),
    enabled: Boolean(vendorId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData: initialData ?? undefined,
  });
}

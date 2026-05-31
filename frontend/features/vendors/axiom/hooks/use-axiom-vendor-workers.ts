'use client';

import { useQuery } from '@tanstack/react-query';
import { listAxiomVendorWorkers } from '@/features/vendors/axiom/api/list-axiom-vendor-workers';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';

export function useAxiomVendorWorkers(vendorId: string | null | undefined) {
  const resolvedVendorId = vendorId ?? 'none';

  return useQuery({
    queryKey: axiomVendorKeys.workers(resolvedVendorId),
    queryFn: () => listAxiomVendorWorkers(resolvedVendorId),
    enabled: Boolean(vendorId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

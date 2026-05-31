'use client';

import { useQuery } from '@tanstack/react-query';
import { listAxiomVendors } from '@/features/vendors/axiom/api/list-axiom-vendors';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';
import { type AxiomVendorListItem } from '@/features/vendors/axiom/types';

export function useAxiomVendors(initialData?: AxiomVendorListItem[]) {
  return useQuery({
    queryKey: axiomVendorKeys.list(),
    queryFn: listAxiomVendors,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { listAxiomBills } from '@/features/bills/axiom/api/list-axiom-bills';
import { axiomBillKeys } from '@/features/bills/axiom/query-keys';

export function useAxiomBills() {
  return useQuery({
    queryKey: axiomBillKeys.list(),
    queryFn: listAxiomBills,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

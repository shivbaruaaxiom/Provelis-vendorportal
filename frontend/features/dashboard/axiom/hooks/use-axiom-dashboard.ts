'use client';

import { useQuery } from '@tanstack/react-query';
import { getAxiomDashboard } from '@/features/dashboard/axiom/api/get-axiom-dashboard';
import { axiomDashboardKeys } from '@/features/dashboard/axiom/query-keys';
import { type DashboardResponse } from '@/features/dashboard/axiom/types';

export function useAxiomDashboard(initialData?: DashboardResponse) {
  return useQuery({
    queryKey: axiomDashboardKeys.summary(),
    queryFn: getAxiomDashboard,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    initialData,
  });
}

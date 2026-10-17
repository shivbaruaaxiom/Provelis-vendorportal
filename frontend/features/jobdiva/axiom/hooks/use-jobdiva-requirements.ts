'use client';

import { useQuery } from '@tanstack/react-query';
import { listJobDivaRequirements } from '@/features/jobdiva/axiom/api/list-jobdiva-requirements';
import { jobdivaRequirementKeys } from '@/features/jobdiva/axiom/query-keys';
import { type JobRequirementListResponse } from '@/features/jobdiva/axiom/types';

export function useJobDivaRequirements(initialData?: JobRequirementListResponse) {
  return useQuery({
    queryKey: jobdivaRequirementKeys.list(),
    queryFn: listJobDivaRequirements,
    initialData,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { getJobDivaRequirement } from '@/features/jobdiva/axiom/api/get-jobdiva-requirement';
import { jobdivaRequirementKeys } from '@/features/jobdiva/axiom/query-keys';
import { type JobRequirementDetail } from '@/features/jobdiva/axiom/types';

export function useJobDivaRequirement(
  requirementId: string,
  initialData?: JobRequirementDetail
) {
  return useQuery({
    queryKey: jobdivaRequirementKeys.detail(requirementId),
    queryFn: () => getJobDivaRequirement(requirementId),
    initialData,
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

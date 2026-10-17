'use client';

import { useQuery } from '@tanstack/react-query';
import { listJobDivaActivities } from '@/features/jobdiva/axiom/api/list-jobdiva-activities';
import { jobdivaActivityKeys } from '@/features/jobdiva/axiom/query-keys';
import { type ActivityListResponse } from '@/features/jobdiva/axiom/types';

export function useJobDivaActivities(initialData?: ActivityListResponse) {
  return useQuery({
    queryKey: jobdivaActivityKeys.list(),
    queryFn: listJobDivaActivities,
    initialData,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

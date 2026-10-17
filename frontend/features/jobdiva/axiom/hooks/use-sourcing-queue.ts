'use client';

import { useQuery } from '@tanstack/react-query';
import { listSourcingQueue } from '@/features/jobdiva/axiom/api/list-sourcing-queue';
import { type SourcingQueueResponse } from '@/features/jobdiva/axiom/types';

export function useSourcingQueue(initialData?: SourcingQueueResponse) {
  return useQuery({
    queryKey: ['axiom-sourcing-queue', 'list'],
    queryFn: listSourcingQueue,
    initialData,
    staleTime: 60 * 1000,
  });
}

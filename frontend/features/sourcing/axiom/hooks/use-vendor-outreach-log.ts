'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorOutreach } from '@/features/sourcing/axiom/api/outreach-log';
import { type OutreachLogResponse } from '@/features/sourcing/axiom/types';

export function useVendorOutreachLog(initialData?: OutreachLogResponse) {
  return useQuery({
    queryKey: ['axiom-vendor-outreach', 'log'],
    queryFn: listVendorOutreach,
    initialData,
    staleTime: 30 * 1000,
  });
}

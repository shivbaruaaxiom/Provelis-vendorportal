'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorWorkers } from '@/features/workers/vendor/api/list-vendor-workers';
import { vendorWorkerKeys } from '@/features/workers/vendor/query-keys';
import { type VendorWorkerItem } from '@/features/workers/vendor/types';

export function useVendorWorkers(initialData?: VendorWorkerItem[]) {
  return useQuery({
    queryKey: vendorWorkerKeys.list(),
    queryFn: listVendorWorkers,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

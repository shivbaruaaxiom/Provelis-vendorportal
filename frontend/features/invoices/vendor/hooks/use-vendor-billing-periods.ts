'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorBillingPeriods } from '@/features/invoices/vendor/api/list-vendor-billing-periods';
import { vendorInvoiceKeys } from '@/features/invoices/vendor/query-keys';

export function useVendorBillingPeriods(workerId: string | null) {
  return useQuery({
    queryKey: vendorInvoiceKeys.billingPeriods(workerId ?? 'none'),
    queryFn: () => listVendorBillingPeriods(workerId as string),
    enabled: Boolean(workerId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

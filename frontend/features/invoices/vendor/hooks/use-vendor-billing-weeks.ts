'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorBillingWeeks } from '@/features/invoices/vendor/api/list-vendor-billing-weeks';
import { vendorInvoiceKeys } from '@/features/invoices/vendor/query-keys';

export function useVendorBillingWeeks(workerId: string | null, periodLabel: string | null) {
  return useQuery({
    queryKey: vendorInvoiceKeys.billingWeeks(workerId ?? 'none', periodLabel ?? 'none'),
    queryFn: () => listVendorBillingWeeks(workerId as string, periodLabel as string),
    enabled: Boolean(workerId && periodLabel),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

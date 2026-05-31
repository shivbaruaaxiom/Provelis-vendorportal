'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorInvoices } from '@/features/invoices/vendor/api/list-vendor-invoices';
import { vendorInvoiceKeys } from '@/features/invoices/vendor/query-keys';
import { type VendorInvoiceStatusItem } from '@/features/invoices/vendor/types';

export function useVendorInvoices(initialData?: VendorInvoiceStatusItem[]) {
  return useQuery({
    queryKey: vendorInvoiceKeys.list(),
    queryFn: listVendorInvoices,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

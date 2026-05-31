'use client';

import { useQuery } from '@tanstack/react-query';
import { getVendorInvoice } from '@/features/invoices/vendor/api/get-vendor-invoice';
import { vendorInvoiceKeys } from '@/features/invoices/vendor/query-keys';
import { type VendorInvoiceDetailItem } from '@/features/invoices/vendor/types';

export function useVendorInvoice(invoiceId: string, initialData?: VendorInvoiceDetailItem | null) {
  return useQuery({
    queryKey: vendorInvoiceKeys.detail(invoiceId),
    queryFn: () => getVendorInvoice(invoiceId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData: initialData ?? undefined,
  });
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorInvoiceAttachments } from '@/features/invoices/vendor/api/list-vendor-invoice-attachments';
import { vendorInvoiceKeys } from '@/features/invoices/vendor/query-keys';
import { type VendorInvoiceFileItem } from '@/features/invoices/vendor/types';

export function useVendorInvoiceAttachments(
  invoiceId: string,
  initialData?: VendorInvoiceFileItem[]
) {
  return useQuery({
    queryKey: vendorInvoiceKeys.attachments(invoiceId),
    queryFn: () => listVendorInvoiceAttachments(invoiceId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

import { apiClient } from '@/lib/api/http-client';
import { type VendorInvoiceDetailItem } from '@/features/invoices/vendor/types';

export function getVendorInvoice(invoiceId: string) {
  return apiClient.get<VendorInvoiceDetailItem>(
    `/api/vendor/invoices/${encodeURIComponent(invoiceId)}`,
    undefined,
    'Failed to load invoice detail.'
  );
}

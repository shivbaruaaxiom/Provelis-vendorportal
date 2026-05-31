import { apiClient } from '@/lib/api/http-client';
import { type VendorInvoiceStatusItem } from '@/features/invoices/vendor/types';

interface VendorInvoiceStatusListResponse {
  invoices: VendorInvoiceStatusItem[];
}

export async function listVendorInvoices() {
  const response = await apiClient.get<VendorInvoiceStatusListResponse>(
    '/api/vendor/invoices',
    undefined,
    'Failed to load invoice statuses.'
  );

  return response.invoices;
}

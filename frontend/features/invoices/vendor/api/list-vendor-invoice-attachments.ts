import { apiClient } from '@/lib/api/http-client';
import { type VendorInvoiceFileItem } from '@/features/invoices/vendor/types';

interface VendorInvoiceAttachmentsResponse {
  files: VendorInvoiceFileItem[];
}

export async function listVendorInvoiceAttachments(invoiceId: string) {
  const response = await apiClient.get<VendorInvoiceAttachmentsResponse>(
    `/api/vendor/invoices/${encodeURIComponent(invoiceId)}/attachments`,
    undefined,
    'Failed to load attachments.'
  );

  return response.files;
}

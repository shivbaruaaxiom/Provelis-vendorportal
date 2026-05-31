import { apiClient } from '@/lib/api/http-client';
import { type VendorBillingPeriodOption } from '@/features/invoices/vendor/types';

interface VendorBillingPeriodListResponse {
  periods: VendorBillingPeriodOption[];
}

export async function listVendorBillingPeriods(workerId: string) {
  const response = await apiClient.get<VendorBillingPeriodListResponse>(
    `/api/vendor/workers/${encodeURIComponent(workerId)}/billing-periods`,
    undefined,
    'Failed to load billing periods.'
  );

  return response.periods;
}

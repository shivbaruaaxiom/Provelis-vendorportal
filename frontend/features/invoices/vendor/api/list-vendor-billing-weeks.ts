import { apiClient } from '@/lib/api/http-client';
import { type VendorBillingWeek } from '@/features/invoices/vendor/types';

interface VendorBillingWeekListResponse {
  weeks: VendorBillingWeek[];
}

export async function listVendorBillingWeeks(workerId: string, periodLabel: string) {
  const response = await apiClient.get<VendorBillingWeekListResponse>(
    `/api/vendor/workers/${encodeURIComponent(workerId)}/billing-periods/${encodeURIComponent(periodLabel)}/weeks`,
    undefined,
    'Failed to load scheduled weekly lines.'
  );

  return response.weeks;
}

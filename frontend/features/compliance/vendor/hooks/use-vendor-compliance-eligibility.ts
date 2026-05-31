'use client';

import { useQuery } from '@tanstack/react-query';
import { getVendorComplianceEligibility } from '@/features/compliance/vendor/api/get-vendor-compliance-eligibility';
import { vendorComplianceKeys } from '@/features/compliance/vendor/query-keys';

export function useVendorComplianceEligibility() {
  return useQuery({
    queryKey: vendorComplianceKeys.eligibility(),
    queryFn: getVendorComplianceEligibility,
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { getAxiomVendorComplianceEligibility } from '@/features/vendors/axiom/api/get-axiom-vendor-compliance-eligibility';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';

export function useAxiomVendorComplianceEligibility(vendorId: string | null | undefined) {
  const resolvedVendorId = vendorId ?? 'none';

  return useQuery({
    queryKey: axiomVendorKeys.complianceEligibility(resolvedVendorId),
    queryFn: () => getAxiomVendorComplianceEligibility(resolvedVendorId),
    enabled: Boolean(vendorId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

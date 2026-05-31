'use client';

import { useQuery } from '@tanstack/react-query';
import { listAxiomVendorComplianceDocuments } from '@/features/vendors/axiom/api/list-axiom-vendor-compliance-documents';
import { axiomVendorKeys } from '@/features/vendors/axiom/query-keys';

export function useAxiomVendorComplianceDocuments(vendorId: string | null | undefined) {
  const resolvedVendorId = vendorId ?? 'none';

  return useQuery({
    queryKey: axiomVendorKeys.complianceDocuments(resolvedVendorId),
    queryFn: () => listAxiomVendorComplianceDocuments(resolvedVendorId),
    enabled: Boolean(vendorId),
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

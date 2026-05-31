'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorComplianceDocuments } from '@/features/compliance/vendor/api/list-vendor-compliance-documents';
import { vendorComplianceKeys } from '@/features/compliance/vendor/query-keys';

export function useVendorComplianceDocuments() {
  return useQuery({
    queryKey: vendorComplianceKeys.documents(),
    queryFn: listVendorComplianceDocuments,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
}

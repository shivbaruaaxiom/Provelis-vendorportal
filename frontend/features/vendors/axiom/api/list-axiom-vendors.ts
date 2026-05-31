import { apiClient } from '@/lib/api/http-client';
import { type AxiomVendorListItem } from '@/features/vendors/axiom/types';

export function listAxiomVendors() {
  return apiClient.get<AxiomVendorListItem[]>(
    '/api/axiom/vendors',
    undefined,
    'Failed to load vendors.'
  );
}

import { apiClient } from '@/lib/api/http-client';
import { type AxiomBillListResponse } from '@/features/bills/axiom/types';

export async function listAxiomBills() {
  const response = await apiClient.get<AxiomBillListResponse>(
    '/api/axiom/bills',
    undefined,
    'Failed to load bills.'
  );
  return response.bills;
}

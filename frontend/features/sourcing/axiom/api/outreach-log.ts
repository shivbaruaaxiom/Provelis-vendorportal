import { apiClient } from '@/lib/api/http-client';
import { type OutreachLogResponse } from '@/features/sourcing/axiom/types';

export async function listVendorOutreach() {
  return apiClient.get<OutreachLogResponse>(
    '/api/axiom/sourcing/outreach',
    undefined,
    'Failed to load vendor outreach log.'
  );
}

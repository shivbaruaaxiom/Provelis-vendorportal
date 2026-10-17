import { apiClient } from '@/lib/api/http-client';
import { type InboundPollResponse } from '@/features/sourcing/axiom/types';

export function pollVendorReplies() {
  return apiClient.post<InboundPollResponse>(
    '/api/axiom/sourcing/inbound/poll',
    undefined,
    undefined,
    'Failed to check for vendor replies.'
  );
}

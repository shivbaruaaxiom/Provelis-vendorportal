import { apiClient } from '@/lib/api/http-client';
import { type SourcingQueueResponse } from '@/features/jobdiva/axiom/types';

export async function listSourcingQueue() {
  return apiClient.get<SourcingQueueResponse>(
    '/api/axiom/sourcing/queue',
    undefined,
    'Failed to load sourcing queue.'
  );
}

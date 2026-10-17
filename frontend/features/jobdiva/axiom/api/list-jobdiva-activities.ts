import { apiClient } from '@/lib/api/http-client';
import { type ActivityListResponse } from '@/features/jobdiva/axiom/types';

export async function listJobDivaActivities() {
  return apiClient.get<ActivityListResponse>(
    '/api/axiom/sourcing/activities',
    undefined,
    'Failed to load sourcing activities.'
  );
}

import { apiClient } from '@/lib/api/http-client';
import {
  type ActivitySyncResponse,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';

export function syncJobDivaActivities(region: SyncRegionArg) {
  return apiClient.post<ActivitySyncResponse>(
    '/api/axiom/sourcing/activities/sync',
    JSON.stringify({ region }),
    undefined,
    'Failed to sync activities from JobDiva.'
  );
}

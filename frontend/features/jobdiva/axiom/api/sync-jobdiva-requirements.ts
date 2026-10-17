import { apiClient } from '@/lib/api/http-client';
import {
  type JobRequirementSyncResponse,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';

export async function syncJobDivaRequirements(region: SyncRegionArg) {
  return apiClient.post<JobRequirementSyncResponse>(
    '/api/axiom/sourcing/requirements/sync',
    JSON.stringify({ region }),
    undefined,
    'Failed to sync job requirements from JobDiva.'
  );
}

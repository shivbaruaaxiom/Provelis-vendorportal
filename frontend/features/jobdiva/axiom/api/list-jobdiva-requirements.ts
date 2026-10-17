import { apiClient } from '@/lib/api/http-client';
import { type JobRequirementListResponse } from '@/features/jobdiva/axiom/types';

export async function listJobDivaRequirements() {
  return apiClient.get<JobRequirementListResponse>(
    '/api/axiom/sourcing/requirements',
    undefined,
    'Failed to load job requirements.'
  );
}

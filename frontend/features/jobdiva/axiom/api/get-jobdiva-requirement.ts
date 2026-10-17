import { apiClient } from '@/lib/api/http-client';
import { type JobRequirementDetail } from '@/features/jobdiva/axiom/types';

export async function getJobDivaRequirement(requirementId: string) {
  return apiClient.get<JobRequirementDetail>(
    `/api/axiom/sourcing/requirements/${encodeURIComponent(requirementId)}`,
    undefined,
    'Failed to load job requirement.'
  );
}

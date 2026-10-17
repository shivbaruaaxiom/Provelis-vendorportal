import { apiClient } from '@/lib/api/http-client';
import {
  type SubmissionCreateRequest,
  type SubmissionItem,
  type SubmissionListResponse,
  type SubmissionStatus,
} from '@/features/sourcing/axiom/types';

export async function listSubmissions() {
  return apiClient.get<SubmissionListResponse>(
    '/api/axiom/sourcing/submissions',
    undefined,
    'Failed to load submissions.'
  );
}

export function createSubmission(payload: SubmissionCreateRequest) {
  return apiClient.post<SubmissionItem>(
    '/api/axiom/sourcing/submissions',
    JSON.stringify(payload),
    undefined,
    'Failed to log submission.'
  );
}

export function updateSubmissionStatus(submissionId: string, status: SubmissionStatus) {
  return apiClient.patch<SubmissionItem>(
    `/api/axiom/sourcing/submissions/${encodeURIComponent(submissionId)}/status`,
    JSON.stringify({ status }),
    undefined,
    'Failed to update status.'
  );
}

export function pushSubmissionToJobDiva(submissionId: string) {
  return apiClient.post<SubmissionItem>(
    `/api/axiom/sourcing/submissions/${encodeURIComponent(submissionId)}/push-to-jobdiva`,
    undefined,
    undefined,
    'Failed to push to JobDiva.'
  );
}

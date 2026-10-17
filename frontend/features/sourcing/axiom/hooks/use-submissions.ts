'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createSubmission,
  listSubmissions,
  pushSubmissionToJobDiva,
  updateSubmissionStatus,
} from '@/features/sourcing/axiom/api/submissions';
import {
  type SubmissionCreateRequest,
  type SubmissionListResponse,
  type SubmissionStatus,
} from '@/features/sourcing/axiom/types';

const KEY = ['axiom-vendor-submissions', 'list'] as const;

export function useSubmissions(initialData?: SubmissionListResponse) {
  return useQuery({
    queryKey: KEY,
    queryFn: listSubmissions,
    initialData,
    staleTime: 30 * 1000,
  });
}

export function useCreateSubmission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: SubmissionCreateRequest) => createSubmission(payload),
    onSuccess: async (item) => {
      toast.success(`Logged ${item.candidate_name}.`);
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to log submission.');
    },
  });
}

export function useUpdateSubmissionStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: SubmissionStatus }) =>
      updateSubmissionStatus(id, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to update status.');
    },
  });
}

export function usePushSubmissionToJobDiva() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => pushSubmissionToJobDiva(id),
    onSuccess: async (item) => {
      toast.success(
        `${item.candidate_name} pushed to JobDiva${item.jobdiva_submittal_id ? ` (submittal ${item.jobdiva_submittal_id})` : ''}.`
      );
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to push to JobDiva.');
    },
  });
}

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/http-client';
import type {
  SurveyPreview,
  SurveySendResult,
  SurveyStatus,
} from '@/features/surveys/axiom/types';

const surveyKeys = {
  status: ['axiom-vendor-survey', 'status'] as const,
  preview: ['axiom-vendor-survey', 'preview'] as const,
};

export function useSurveyPreview(enabled: boolean) {
  return useQuery({
    queryKey: surveyKeys.preview,
    queryFn: () =>
      apiClient.post<SurveyPreview>(
        '/api/axiom/sourcing/survey/preview',
        JSON.stringify({ survey_base_url: window.location.origin }),
        undefined,
        'Failed to build survey preview.',
      ),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useSurveyStatus(initialData?: SurveyStatus) {
  return useQuery({
    queryKey: surveyKeys.status,
    queryFn: () =>
      apiClient.get<SurveyStatus>(
        '/api/axiom/sourcing/survey',
        undefined,
        'Failed to load survey status.',
      ),
    initialData,
    staleTime: 30 * 1000,
  });
}

export function useSendSurvey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vendorIds: string[]) =>
      apiClient.post<SurveySendResult>(
        '/api/axiom/sourcing/survey/send',
        JSON.stringify({
          survey_base_url: window.location.origin,
          vendor_ids: vendorIds,
        }),
        undefined,
        'Failed to send survey.',
      ),
    onSuccess: async (result) => {
      const extra = [
        result.skipped ? `${result.skipped} skipped (no email)` : null,
        result.failed ? `${result.failed} failed` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      toast.success(
        `Survey sent to ${result.sent} vendor${result.sent === 1 ? '' : 's'}${
          extra ? ` · ${extra}` : ''
        }.`,
      );
      await queryClient.invalidateQueries({ queryKey: surveyKeys.status });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to send survey.');
    },
  });
}

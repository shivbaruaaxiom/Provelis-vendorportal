'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { syncJobDivaRequirements } from '@/features/jobdiva/axiom/api/sync-jobdiva-requirements';
import { jobdivaRequirementKeys } from '@/features/jobdiva/axiom/query-keys';
import {
  type JobRequirementSyncResponse,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';

export function useSyncJobDivaRequirements() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (region: SyncRegionArg) => syncJobDivaRequirements(region),
    onSuccess: async (data: JobRequirementSyncResponse) => {
      const results = data.results ?? [];
      const upserted = results.reduce((sum, r) => sum + r.upserted, 0);
      const errored = results.filter((r) => r.error);

      if (results.length === 0) {
        toast.warning('No configured JobDiva region matched that selection.');
      } else if (errored.length > 0) {
        toast.error(
          `Sync completed with issues: ${errored.map((r) => `${r.region} — ${r.error}`).join('; ')}`
        );
      } else {
        const per = results.map((r) => `${r.region}: ${r.upserted}`).join(' · ');
        toast.success(`Synced ${upserted} job${upserted === 1 ? '' : 's'} from JobDiva (${per}).`);
      }

      await queryClient.invalidateQueries({ queryKey: jobdivaRequirementKeys.list() });
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Failed to sync from JobDiva.';
      toast.error(message);
    },
  });
}

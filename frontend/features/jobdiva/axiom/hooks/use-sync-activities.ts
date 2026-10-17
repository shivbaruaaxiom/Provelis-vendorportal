'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { syncJobDivaActivities } from '@/features/jobdiva/axiom/api/sync-activities';
import { jobdivaActivityKeys } from '@/features/jobdiva/axiom/query-keys';
import {
  type ActivitySyncResponse,
  type SyncRegionArg,
} from '@/features/jobdiva/axiom/types';

export function useSyncJobDivaActivities() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (region: SyncRegionArg) => syncJobDivaActivities(region),
    onSuccess: async (data: ActivitySyncResponse) => {
      const results = data.results ?? [];
      const errored = results.filter((r) => r.error);
      const upserted = results.reduce((sum, r) => sum + r.upserted, 0);
      if (results.length === 0) {
        toast.warning('No configured JobDiva region matched that selection.');
      } else if (errored.length > 0) {
        toast.error(`Sync issues: ${errored.map((r) => `${r.region} — ${r.error}`).join('; ')}`);
      } else {
        toast.success(`Synced ${upserted} activity record(s) over the last ${data.window_days} days.`);
      }
      await queryClient.invalidateQueries({ queryKey: jobdivaActivityKeys.list() });
      // Pipeline counts feed the queue + requirements too.
      await queryClient.invalidateQueries({ queryKey: ['axiom-sourcing-queue', 'list'] });
      await queryClient.invalidateQueries({ queryKey: ['axiom-jobdiva-requirements', 'list'] });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to sync activities.');
    },
  });
}

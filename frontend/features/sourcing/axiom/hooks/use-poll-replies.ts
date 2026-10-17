'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { pollVendorReplies } from '@/features/sourcing/axiom/api/poll-replies';
import { type InboundPollResponse } from '@/features/sourcing/axiom/types';

export function usePollVendorReplies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => pollVendorReplies(),
    onSuccess: async (data: InboundPollResponse) => {
      if (data.matched_created > 0) {
        toast.success(
          `${data.matched_created} new candidate${data.matched_created === 1 ? '' : 's'} from ${data.scanned} message(s).`
        );
      } else if (data.notes.length > 0) {
        toast.warning(data.notes[0]);
      } else {
        toast.info(`Checked ${data.scanned} message(s) — no new candidate replies.`);
      }
      await queryClient.invalidateQueries({ queryKey: ['axiom-vendor-outreach', 'log'] });
      await queryClient.invalidateQueries({ queryKey: ['axiom-vendor-submissions', 'list'] });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Failed to check for replies.');
    },
  });
}

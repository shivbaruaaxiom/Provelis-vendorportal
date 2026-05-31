'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { replyToVendorTicket } from '@/features/tickets/vendor/api/reply-to-vendor-ticket';
import { appendMessageToTicketDetail, invalidateTicketDetail, invalidateTicketLists } from '@/features/tickets/shared/invalidation';

export function useReplyToVendorTicket(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (formData: FormData) => replyToVendorTicket(ticketId, formData),
    onSuccess: async (message) => {
      appendMessageToTicketDetail(queryClient, 'vendor', ticketId, message);
      appendMessageToTicketDetail(queryClient, 'axiom', ticketId, message);
      await Promise.all([
        invalidateTicketDetail(queryClient, 'vendor', ticketId),
        invalidateTicketLists(queryClient),
      ]);
    },
  });
}

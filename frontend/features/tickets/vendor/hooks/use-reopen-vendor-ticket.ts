'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { reopenVendorTicket } from '@/features/tickets/vendor/api/reopen-vendor-ticket';
import { invalidateTicketLists, setTicketDetail, syncTicketAcrossLists } from '@/features/tickets/shared/invalidation';

export function useReopenVendorTicket(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => reopenVendorTicket(ticketId),
    onSuccess: async (ticket) => {
      setTicketDetail(queryClient, 'vendor', ticket);
      syncTicketAcrossLists(queryClient, ticket);
      await invalidateTicketLists(queryClient);
    },
  });
}

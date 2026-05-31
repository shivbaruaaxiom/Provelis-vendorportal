'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { closeVendorTicket } from '@/features/tickets/vendor/api/close-vendor-ticket';
import { invalidateTicketLists, setTicketDetail, syncTicketAcrossLists } from '@/features/tickets/shared/invalidation';

export function useCloseVendorTicket(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => closeVendorTicket(ticketId),
    onSuccess: async (ticket) => {
      setTicketDetail(queryClient, 'vendor', ticket);
      syncTicketAcrossLists(queryClient, ticket);
      await invalidateTicketLists(queryClient);
    },
  });
}

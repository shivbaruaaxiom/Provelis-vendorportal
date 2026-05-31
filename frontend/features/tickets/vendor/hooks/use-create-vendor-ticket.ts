'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createVendorTicket } from '@/features/tickets/vendor/api/create-vendor-ticket';
import { invalidateTicketLists, setTicketDetail, syncTicketAcrossLists } from '@/features/tickets/shared/invalidation';

export function useCreateVendorTicket() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createVendorTicket,
    onSuccess: async (ticket) => {
      setTicketDetail(queryClient, 'vendor', ticket);
      syncTicketAcrossLists(queryClient, ticket, { insertAtTop: true, roles: ['vendor'] });
      await invalidateTicketLists(queryClient);
    },
  });
}

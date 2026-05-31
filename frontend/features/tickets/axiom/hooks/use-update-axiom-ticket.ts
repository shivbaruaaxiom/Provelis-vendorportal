'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateAxiomTicket } from '@/features/tickets/axiom/api/update-axiom-ticket';
import { invalidateTicketLists, setTicketDetail, syncTicketAcrossLists } from '@/features/tickets/shared/invalidation';
import { type TicketUpdateRequest } from '@/features/tickets/shared/types';

export function useUpdateAxiomTicket(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: TicketUpdateRequest) => updateAxiomTicket(ticketId, payload),
    onSuccess: async (ticket) => {
      setTicketDetail(queryClient, 'axiom', ticket);
      syncTicketAcrossLists(queryClient, ticket);
      await invalidateTicketLists(queryClient);
    },
  });
}

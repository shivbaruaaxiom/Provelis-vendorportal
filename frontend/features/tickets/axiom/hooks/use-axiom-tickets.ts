'use client';

import { useQuery } from '@tanstack/react-query';
import { listAxiomTickets } from '@/features/tickets/axiom/api/list-axiom-tickets';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { type TicketListItem } from '@/features/tickets/shared/types';

export function useAxiomTickets(initialData?: TicketListItem[]) {
  return useQuery({
    queryKey: ticketKeys.list('axiom'),
    queryFn: listAxiomTickets,
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

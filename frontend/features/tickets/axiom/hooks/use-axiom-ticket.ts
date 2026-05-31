'use client';

import { useQuery } from '@tanstack/react-query';
import { getAxiomTicket } from '@/features/tickets/axiom/api/get-axiom-ticket';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function useAxiomTicket(ticketId: string, initialData?: TicketDetailResponse) {
  return useQuery({
    queryKey: ticketKeys.detail('axiom', ticketId),
    queryFn: () => getAxiomTicket(ticketId),
    enabled: ticketId.length > 0,
    staleTime: 15 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

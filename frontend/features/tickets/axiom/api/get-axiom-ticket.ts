import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function getAxiomTicket(ticketId: string) {
  return apiClient.get<TicketDetailResponse>(
    `/api/axiom/tickets/${ticketId}`,
    undefined,
    'Failed to load ticket.'
  );
}

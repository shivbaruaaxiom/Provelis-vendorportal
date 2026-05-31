import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse, type TicketUpdateRequest } from '@/features/tickets/shared/types';

export function updateAxiomTicket(ticketId: string, payload: TicketUpdateRequest) {
  return apiClient.patch<TicketDetailResponse>(
    `/api/axiom/tickets/${ticketId}`,
    JSON.stringify(payload),
    undefined,
    'Failed to update ticket.'
  );
}

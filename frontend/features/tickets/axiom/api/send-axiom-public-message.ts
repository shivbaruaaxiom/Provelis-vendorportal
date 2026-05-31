import { apiClient } from '@/lib/api/http-client';
import { type TicketMessageResponse } from '@/features/tickets/shared/types';

export function sendAxiomPublicMessage(ticketId: string, formData: FormData) {
  return apiClient.post<TicketMessageResponse>(
    `/api/axiom/tickets/${ticketId}/messages/public`,
    formData,
    undefined,
    'Failed to send public reply.'
  );
}

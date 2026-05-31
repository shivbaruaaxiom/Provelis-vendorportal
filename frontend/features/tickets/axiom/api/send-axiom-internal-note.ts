import { apiClient } from '@/lib/api/http-client';
import { type TicketMessageResponse } from '@/features/tickets/shared/types';

export function sendAxiomInternalNote(ticketId: string, formData: FormData) {
  return apiClient.post<TicketMessageResponse>(
    `/api/axiom/tickets/${ticketId}/messages/internal`,
    formData,
    undefined,
    'Failed to send internal note.'
  );
}

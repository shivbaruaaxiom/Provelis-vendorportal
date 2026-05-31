import { apiClient } from '@/lib/api/http-client';
import { type TicketMessageResponse } from '@/features/tickets/shared/types';

export function replyToVendorTicket(ticketId: string, formData: FormData) {
  return apiClient.post<TicketMessageResponse>(
    `/api/vendor/tickets/${ticketId}/messages`,
    formData,
    undefined,
    'Failed to send reply.'
  );
}

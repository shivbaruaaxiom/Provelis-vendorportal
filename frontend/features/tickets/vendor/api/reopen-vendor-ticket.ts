import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function reopenVendorTicket(ticketId: string) {
  return apiClient.post<TicketDetailResponse>(
    `/api/vendor/tickets/${ticketId}/reopen`,
    null,
    undefined,
    'Failed to reopen ticket.'
  );
}

import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function closeVendorTicket(ticketId: string) {
  return apiClient.post<TicketDetailResponse>(
    `/api/vendor/tickets/${ticketId}/close`,
    null,
    undefined,
    'Failed to close ticket.'
  );
}

import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function getVendorTicket(ticketId: string) {
  return apiClient.get<TicketDetailResponse>(
    `/api/vendor/tickets/${ticketId}`,
    undefined,
    'Failed to load ticket.'
  );
}

import { apiClient } from '@/lib/api/http-client';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function createVendorTicket(formData: FormData) {
  return apiClient.post<TicketDetailResponse>(
    '/api/vendor/tickets',
    formData,
    undefined,
    'Failed to create ticket.'
  );
}

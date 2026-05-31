import { apiClient } from '@/lib/api/http-client';
import { type TicketListItem } from '@/features/tickets/shared/types';

export function listVendorTickets() {
  return apiClient.get<TicketListItem[]>('/api/vendor/tickets', undefined, 'Failed to load tickets.');
}

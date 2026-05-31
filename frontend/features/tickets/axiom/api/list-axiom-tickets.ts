import { apiClient } from '@/lib/api/http-client';
import { type TicketListItem } from '@/features/tickets/shared/types';

export function listAxiomTickets() {
  return apiClient.get<TicketListItem[]>('/api/axiom/tickets', undefined, 'Failed to load ticket inbox.');
}

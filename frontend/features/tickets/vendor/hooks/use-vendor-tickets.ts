'use client';

import { useQuery } from '@tanstack/react-query';
import { listVendorTickets } from '@/features/tickets/vendor/api/list-vendor-tickets';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { type TicketListItem } from '@/features/tickets/shared/types';

export function useVendorTickets(initialData?: TicketListItem[]) {
  return useQuery({
    queryKey: ticketKeys.list('vendor'),
    queryFn: listVendorTickets,
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { getVendorTicket } from '@/features/tickets/vendor/api/get-vendor-ticket';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { type TicketDetailResponse } from '@/features/tickets/shared/types';

export function useVendorTicket(ticketId: string, initialData?: TicketDetailResponse) {
  return useQuery({
    queryKey: ticketKeys.detail('vendor', ticketId),
    queryFn: () => getVendorTicket(ticketId),
    enabled: ticketId.length > 0,
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
    initialData,
  });
}

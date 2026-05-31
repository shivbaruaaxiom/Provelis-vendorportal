import { QueryClient } from '@tanstack/react-query';
import { ticketKeys } from '@/features/tickets/shared/query-keys';
import { type TicketDetailResponse, type TicketListItem, type TicketMessageResponse } from '@/features/tickets/shared/types';

function mergeTicketIntoListItems(
  items: TicketListItem[] | undefined,
  ticket: TicketListItem,
  insertAtTop = false
) {
  if (!items) {
    return items;
  }

  const existingIndex = items.findIndex((item) => item.ticket_id === ticket.ticket_id);
  if (existingIndex === -1) {
    return insertAtTop ? [ticket, ...items] : items;
  }

  return items.map((item) => (item.ticket_id === ticket.ticket_id ? { ...item, ...ticket } : item));
}

export function setTicketDetail(
  queryClient: QueryClient,
  role: 'vendor' | 'axiom',
  ticket: TicketDetailResponse
) {
  queryClient.setQueryData(ticketKeys.detail(role, ticket.ticket_id), ticket);
}

export function appendMessageToTicketDetail(
  queryClient: QueryClient,
  role: 'vendor' | 'axiom',
  ticketId: string,
  message: TicketMessageResponse
) {
  queryClient.setQueryData<TicketDetailResponse | undefined>(
    ticketKeys.detail(role, ticketId),
    (current) => {
      if (!current) {
        return current;
      }

      if (current.messages.some((existing) => existing.message_id === message.message_id)) {
        return current;
      }

      return {
        ...current,
        messages: [...current.messages, message],
      };
    }
  );
}

export function syncTicketAcrossLists(
  queryClient: QueryClient,
  ticket: TicketListItem,
  options?: { insertAtTop?: boolean; roles?: Array<'vendor' | 'axiom'> }
) {
  const roles = options?.roles ?? ['vendor', 'axiom'];
  for (const role of roles) {
    queryClient.setQueryData<TicketListItem[] | undefined>(ticketKeys.list(role), (current) =>
      mergeTicketIntoListItems(current, ticket, options?.insertAtTop ?? false)
    );
  }
}

export async function invalidateTicketLists(
  queryClient: QueryClient,
  roles: Array<'vendor' | 'axiom'> = ['vendor', 'axiom']
) {
  await Promise.all(
    roles.map((role) => queryClient.invalidateQueries({ queryKey: ticketKeys.list(role) }))
  );
}

export async function invalidateTicketDetail(
  queryClient: QueryClient,
  role: 'vendor' | 'axiom',
  ticketId: string
) {
  await queryClient.invalidateQueries({ queryKey: ticketKeys.detail(role, ticketId) });
}

export const ticketKeys = {
  all: ['tickets'] as const,
  role: (role: 'vendor' | 'axiom') => [...ticketKeys.all, role] as const,
  list: (role: 'vendor' | 'axiom') => [...ticketKeys.role(role), 'list'] as const,
  detail: (role: 'vendor' | 'axiom', ticketId: string) =>
    [...ticketKeys.role(role), 'detail', ticketId] as const,
};

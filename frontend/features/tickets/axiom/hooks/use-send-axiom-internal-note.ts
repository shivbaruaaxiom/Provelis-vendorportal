'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sendAxiomInternalNote } from '@/features/tickets/axiom/api/send-axiom-internal-note';
import { appendMessageToTicketDetail, invalidateTicketDetail, invalidateTicketLists } from '@/features/tickets/shared/invalidation';

export function useSendAxiomInternalNote(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (formData: FormData) => sendAxiomInternalNote(ticketId, formData),
    onSuccess: async (message) => {
      appendMessageToTicketDetail(queryClient, 'axiom', ticketId, message);
      await Promise.all([
        invalidateTicketDetail(queryClient, 'axiom', ticketId),
        invalidateTicketLists(queryClient, ['axiom']),
      ]);
    },
  });
}

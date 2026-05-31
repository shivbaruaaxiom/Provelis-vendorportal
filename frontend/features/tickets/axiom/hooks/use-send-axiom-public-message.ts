'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sendAxiomPublicMessage } from '@/features/tickets/axiom/api/send-axiom-public-message';
import { appendMessageToTicketDetail, invalidateTicketDetail, invalidateTicketLists } from '@/features/tickets/shared/invalidation';

export function useSendAxiomPublicMessage(ticketId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (formData: FormData) => sendAxiomPublicMessage(ticketId, formData),
    onSuccess: async (message) => {
      appendMessageToTicketDetail(queryClient, 'axiom', ticketId, message);
      appendMessageToTicketDetail(queryClient, 'vendor', ticketId, message);
      await Promise.all([
        invalidateTicketDetail(queryClient, 'axiom', ticketId),
        invalidateTicketLists(queryClient),
      ]);
    },
  });
}

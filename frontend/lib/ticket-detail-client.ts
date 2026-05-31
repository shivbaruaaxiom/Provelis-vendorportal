import { type TicketDetailResponse } from '@/lib/tickets';

interface TicketDetailErrorPayload {
  detail?: string;
}

export async function fetchClientTicketDetail(path: string): Promise<TicketDetailResponse> {
  const response = await fetch(path, { cache: 'no-store' });
  const payload = (await response.json().catch(() => null)) as
    | TicketDetailResponse
    | TicketDetailErrorPayload
    | null;

  if (!response.ok) {
    throw new Error(
      payload && 'detail' in payload && typeof payload.detail === 'string'
        ? payload.detail
        : 'Failed to refresh ticket.'
    );
  }

  return payload as TicketDetailResponse;
}

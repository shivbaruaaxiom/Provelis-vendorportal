import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  _request: Request,
  context: { params: Promise<{ ticketId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { ticketId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/vendor/tickets/${ticketId}/reopen`,
    { method: 'POST' },
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

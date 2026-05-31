import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(_request: Request, context: any) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { ticketId } = await context.params;
  const response = await fetchBackendFromServer(`/api/v1/axiom/tickets/${ticketId}`, undefined, token);
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

export async function PATCH(request: Request, context: any) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { ticketId } = await context.params;
  const body = await request.json();
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/tickets/${ticketId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

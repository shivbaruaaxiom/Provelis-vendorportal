import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  request: Request,
  context: { params: Promise<{ ticketId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { ticketId } = await context.params;
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  const body = contentType.includes('multipart/form-data')
    ? await request.formData()
    : await request.json();
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/tickets/${ticketId}/messages/internal`,
    {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    },
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

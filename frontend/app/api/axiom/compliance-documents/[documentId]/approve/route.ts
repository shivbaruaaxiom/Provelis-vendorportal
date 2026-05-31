import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  request: Request,
  context: { params: Promise<{ documentId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { documentId } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/compliance-documents/${encodeURIComponent(documentId)}/approve`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    },
    token
  );
  const responsePayload = await response.json();
  return NextResponse.json(responsePayload, { status: response.status });
}

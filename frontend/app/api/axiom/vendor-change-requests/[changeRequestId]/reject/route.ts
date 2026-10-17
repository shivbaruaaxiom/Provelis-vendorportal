import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  request: Request,
  context: { params: Promise<{ changeRequestId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { changeRequestId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-change-requests/${changeRequestId}/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    token
  );

  const payload = await response.json().catch(() => ({}));
  return NextResponse.json(payload, { status: response.status });
}

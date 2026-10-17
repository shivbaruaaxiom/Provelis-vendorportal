import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  _request: Request,
  context: { params: Promise<{ changeRequestId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { changeRequestId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-change-requests/${changeRequestId}/approve`,
    { method: 'POST' },
    token
  );

  const payload = await response.json().catch(() => ({}));
  return NextResponse.json(payload, { status: response.status });
}

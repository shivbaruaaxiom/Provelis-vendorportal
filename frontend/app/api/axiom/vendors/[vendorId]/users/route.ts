import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  request: Request,
  context: { params: Promise<{ vendorId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: 'Invalid request payload.' }, { status: 400 });
  }

  const { vendorId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendors/${vendorId}/users`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

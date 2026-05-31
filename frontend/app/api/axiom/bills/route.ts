import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/bills',
    { method: 'GET' },
    token
  );
  const rawBody = await response.text();

  if (!rawBody.trim()) {
    return NextResponse.json({ bills: [] }, { status: response.status });
  }

  try {
    const payload = JSON.parse(rawBody) as unknown;
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json(
      { detail: rawBody || 'Failed to load bills.' },
      { status: response.ok ? 502 : response.status }
    );
  }
}

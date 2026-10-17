import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(request: Request) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/survey/preview',
    { method: 'POST', body: JSON.stringify(body ?? {}) },
    token,
  );
  const payload = await response
    .json()
    .catch(() => ({ detail: 'Failed to build survey preview.' }));
  return NextResponse.json(payload, { status: response.status });
}

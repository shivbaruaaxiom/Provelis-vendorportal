import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/submissions',
    { method: 'GET' },
    token
  );
  const rawBody = (await response.text()).trim();
  if (!rawBody) {
    return NextResponse.json(
      { items: [], total: 0, new_count: 0, in_review_count: 0, pushed_count: 0, rejected_count: 0 },
      { status: response.status }
    );
  }
  try {
    return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
  } catch {
    return NextResponse.json({ detail: 'Failed to parse submissions.' }, { status: response.status });
  }
}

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
    '/api/v1/axiom/sourcing/submissions',
    { method: 'POST', body: JSON.stringify(body ?? {}) },
    token
  );
  const payload = await response.json().catch(() => ({ detail: 'Failed to log submission.' }));
  return NextResponse.json(payload, { status: response.status });
}

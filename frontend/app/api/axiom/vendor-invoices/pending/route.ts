import { NextRequest, NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(request: NextRequest) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const scope = url.searchParams.get('scope')?.trim().toLowerCase() === 'history' ? 'history' : 'review';
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-invoices/pending?scope=${encodeURIComponent(scope)}`,
    { method: 'GET' },
    token
  );

  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json({ invoices: [] }, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ invoices: [] }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || 'Failed to load pending invoices.' },
    { status: response.status }
  );
}

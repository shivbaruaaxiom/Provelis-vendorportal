import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

interface RouteContext {
  params: Promise<{ invoiceId: string; lineId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { invoiceId, lineId } = await context.params;
  const body = await request.text();
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/lines/${encodeURIComponent(lineId)}/approve`,
    {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/json',
      },
    },
    token
  );

  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json({ detail: 'Line approval failed.' }, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: 'Line approval failed.' }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || 'Line approval failed.' },
    { status: response.status }
  );
}

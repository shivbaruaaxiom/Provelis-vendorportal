import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

interface RouteContext {
  params: Promise<{ invoiceId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { invoiceId } = await context.params;

  let response: Response;
  try {
    response = await fetchBackendFromServer(
      `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/approve`,
      {
        method: 'POST',
      },
      token,
      120_000 // Bill creation involves QuickBooks API calls — allow up to 2 minutes.
    );
  } catch (error) {
    const isTimeout =
      error instanceof DOMException && error.name === 'AbortError';
    return NextResponse.json(
      {
        detail: isTimeout
          ? 'Invoice approval is still processing. Please refresh in a moment.'
          : 'Invoice approval failed.',
      },
      { status: isTimeout ? 202 : 502 }
    );
  }

  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json({ detail: 'Invoice approval failed.' }, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: 'Invoice approval failed.' }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || 'Invoice approval failed.' },
    { status: response.status }
  );
}

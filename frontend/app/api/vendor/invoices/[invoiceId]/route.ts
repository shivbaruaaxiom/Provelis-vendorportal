import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(
  _request: Request,
  context: { params: Promise<{ invoiceId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { invoiceId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/vendor/invoices/${encodeURIComponent(invoiceId)}`,
    undefined,
    token
  );

  return proxyInvoiceResponse(response, 'Failed to load invoice detail.');
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ invoiceId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json({ detail: 'Multipart form data is required.' }, { status: 400 });
  }

  const { invoiceId } = await context.params;
  const body = await request.formData();
  const response = await fetchBackendFromServer(
    `/api/v1/vendor/invoices/${encodeURIComponent(invoiceId)}`,
    {
      method: 'PATCH',
      body,
    },
    token
  );

  return proxyInvoiceResponse(response, 'Invoice correction failed.');
}

async function proxyInvoiceResponse(response: Response, fallbackMessage: string) {
  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const responseContentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json({ detail: fallbackMessage }, { status: response.status });
  }

  if (responseContentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: fallbackMessage }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || fallbackMessage },
    { status: response.status }
  );
}

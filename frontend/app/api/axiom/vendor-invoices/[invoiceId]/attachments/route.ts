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
    `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/attachments`,
    { method: 'GET' },
    token
  );

  const rawBody = await response.text();
  if (!rawBody.trim()) {
    return NextResponse.json({ detail: 'Failed to load attachments.' }, { status: response.status });
  }
  try {
    return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
  } catch {
    return NextResponse.json({ detail: 'Failed to load attachments.' }, { status: response.status });
  }
}

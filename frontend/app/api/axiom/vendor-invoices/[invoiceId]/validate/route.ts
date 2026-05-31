import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ invoiceId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { invoiceId } = await params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/validate`,
    { method: 'POST' },
    token
  );

  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

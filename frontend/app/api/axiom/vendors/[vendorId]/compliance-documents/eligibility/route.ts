import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(
  _request: Request,
  context: { params: Promise<{ vendorId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { vendorId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendors/${encodeURIComponent(vendorId)}/compliance-documents/eligibility`,
    undefined,
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

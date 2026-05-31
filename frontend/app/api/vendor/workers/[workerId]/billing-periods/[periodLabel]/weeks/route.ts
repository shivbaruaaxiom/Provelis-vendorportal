import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workerId: string; periodLabel: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { workerId, periodLabel } = await params;
  const response = await fetchBackendFromServer(
    `/api/v1/vendor/workers/${workerId}/billing-periods/${encodeURIComponent(periodLabel)}/weeks`,
    undefined,
    token
  );

  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const responseContentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json(
      { detail: 'Failed to load billing-period weeks.' },
      { status: response.status }
    );
  }

  if (responseContentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json(
        { detail: 'Failed to load billing-period weeks.' },
        { status: response.status }
      );
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || 'Failed to load billing-period weeks.' },
    { status: response.status }
  );
}

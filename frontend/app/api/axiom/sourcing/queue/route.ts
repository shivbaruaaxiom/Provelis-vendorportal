import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/queue',
    { method: 'GET' },
    token
  );
  const rawBody = (await response.text()).trim();
  if (!rawBody) {
    return NextResponse.json(
      { items: [], summary: { total: 0, awaiting_outreach: 0, outreach_sent: 0 } },
      { status: response.status }
    );
  }
  try {
    return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
  } catch {
    return NextResponse.json({ detail: 'Failed to parse sourcing queue.' }, { status: response.status });
  }
}

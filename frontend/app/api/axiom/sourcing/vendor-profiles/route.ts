import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  const response = await fetchBackendFromServer(
    '/api/v1/axiom/sourcing/vendor-profiles',
    { method: 'GET' },
    token
  );
  const rawBody = (await response.text()).trim();
  if (!rawBody) {
    return NextResponse.json({ profiles: [] }, { status: response.status });
  }
  try {
    return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
  } catch {
    return NextResponse.json({ detail: 'Failed to parse vendor profiles.' }, { status: response.status });
  }
}

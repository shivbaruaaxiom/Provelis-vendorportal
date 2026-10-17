import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

interface RouteContext {
  params: Promise<{ requirementId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { requirementId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/sourcing/requirements/${encodeURIComponent(requirementId)}`,
    { method: 'GET' },
    token
  );

  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (contentType.includes('application/json') && rawBody) {
    try {
      return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json(
        { detail: 'Failed to parse job requirement.' },
        { status: response.status }
      );
    }
  }

  return NextResponse.json(
    { detail: rawBody || response.statusText || 'Failed to load job requirement.' },
    { status: response.status }
  );
}

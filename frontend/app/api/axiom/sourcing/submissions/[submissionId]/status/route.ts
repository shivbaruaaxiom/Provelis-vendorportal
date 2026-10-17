import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

interface RouteContext {
  params: Promise<{ submissionId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { submissionId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/sourcing/submissions/${encodeURIComponent(submissionId)}/status`,
    { method: 'PATCH', body: JSON.stringify(body ?? {}) },
    token
  );
  const payload = await response.json().catch(() => ({ detail: 'Failed to update status.' }));
  return NextResponse.json(payload, { status: response.status });
}

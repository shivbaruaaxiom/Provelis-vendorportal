import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ vendorId: string; userId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: 'Invalid request payload.' }, { status: 400 });
  }

  const { vendorId, userId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendors/${vendorId}/users/${userId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    token
  );
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ vendorId: string; userId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { vendorId, userId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/axiom/vendors/${vendorId}/users/${userId}`,
    {
      method: 'DELETE',
    },
    token
  );

  if (response.status === 204) {
    return new NextResponse(null, { status: 204 });
  }

  const rawBody = await response.text();
  const payload = rawBody
    ? (() => {
        try {
          return JSON.parse(rawBody) as unknown;
        } catch {
          return { detail: rawBody };
        }
      })()
    : {
        detail: response.ok
          ? 'Request completed successfully.'
          : 'The backend returned an empty response.',
      };
  return NextResponse.json(payload, { status: response.status });
}

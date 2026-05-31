import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ notifications: [] }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/vendor/notifications',
    undefined,
    token
  );

  if (!response.ok) {
    return NextResponse.json({ notifications: [] }, { status: response.status });
  }

  const data = (await response.json()) as { notifications: unknown[] };
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ updated_count: 0 }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const response = await fetchBackendFromServer(
    '/api/v1/vendor/notifications/read',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    token
  );

  const data = (await response.json().catch(() => ({ updated_count: 0 }))) as {
    updated_count?: number;
  };
  return NextResponse.json(data, { status: response.status });
}

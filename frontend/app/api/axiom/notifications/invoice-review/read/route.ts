import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function POST() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ updated_count: 0 }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/notifications/invoice-review/read',
    {
      method: 'POST',
    },
    token
  );

  const data = (await response.json().catch(() => ({ updated_count: 0 }))) as {
    updated_count?: number;
  };
  return NextResponse.json(data, { status: response.status });
}

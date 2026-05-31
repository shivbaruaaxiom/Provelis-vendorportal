import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ unread_count: 0 }, { status: 401 });
  }

  try {
    const response = await fetchBackendFromServer(
      '/api/v1/vendor/notifications/compliance/unread-count',
      undefined,
      token
    );

    if (!response.ok) {
      return NextResponse.json({ unread_count: 0 }, { status: response.status });
    }

    const data = (await response.json()) as { unread_count: number };
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ unread_count: 0 });
  }
}

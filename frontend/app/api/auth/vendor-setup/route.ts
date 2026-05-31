import { NextResponse } from 'next/server';
import { fetchBackendFromServer } from '@/lib/server-backend';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  if (!token) {
    return NextResponse.json({ detail: 'Setup token is required.' }, { status: 400 });
  }

  const response = await fetchBackendFromServer(
    `/api/v1/auth/vendor-setup?token=${encodeURIComponent(token)}`
  );
  return buildProxyResponse(response);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: 'Invalid request payload.' }, { status: 400 });
  }

  const response = await fetchBackendFromServer('/api/v1/auth/vendor-setup/complete', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return buildProxyResponse(response);
}

async function buildProxyResponse(response: Response) {
  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return new NextResponse(null, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, {
        status: response.status,
      });
    } catch {
      return NextResponse.json(
        { detail: 'Vendor setup service returned an invalid response.' },
        { status: 502 }
      );
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || 'Vendor setup failed.' },
    { status: response.status }
  );
}

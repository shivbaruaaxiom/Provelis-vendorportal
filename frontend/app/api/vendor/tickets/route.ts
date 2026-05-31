import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer('/api/v1/vendor/tickets', undefined, token);
  const payload = await response.json();
  return NextResponse.json(payload, { status: response.status });
}

export async function POST(request: Request) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  let body: BodyInit | null;
  let headers: HeadersInit | undefined;

  if (contentType.includes('multipart/form-data')) {
    body = await request.formData();
    headers = undefined;
  } else {
    let jsonBody: unknown;
    try {
      jsonBody = await request.json();
    } catch {
      return NextResponse.json({ detail: 'Invalid request payload.' }, { status: 400 });
    }
    body = JSON.stringify(jsonBody);
    headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  }

  const response = await fetchBackendFromServer(
    '/api/v1/vendor/tickets',
    {
      method: 'POST',
      headers,
      body,
    },
    token
  );
  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const responseContentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  return buildVendorTicketProxyResponse(response, trimmedBody, responseContentType);
}

function buildVendorTicketProxyResponse(
  response: Response,
  trimmedBody: string,
  contentType: string
) {
  if (!trimmedBody) {
    return NextResponse.json({ detail: 'Ticket creation failed' }, { status: response.status });
  }

  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: 'Ticket creation failed' }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || 'Ticket creation failed' },
    { status: response.status }
  );
}

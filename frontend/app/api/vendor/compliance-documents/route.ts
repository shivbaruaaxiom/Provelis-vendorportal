import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

async function jsonProxy(response: Response, fallbackDetail: string) {
  const rawBody = await response.text();
  const trimmedBody = rawBody.trim();
  const responseContentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!trimmedBody) {
    return NextResponse.json({ detail: fallbackDetail }, { status: response.status });
  }

  if (responseContentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(trimmedBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json({ detail: fallbackDetail }, { status: response.status });
    }
  }

  return NextResponse.json(
    { detail: trimmedBody || response.statusText || fallbackDetail },
    { status: response.status }
  );
}

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/vendor/compliance-documents',
    undefined,
    token
  );
  return jsonProxy(response, 'Failed to load compliance documents.');
}

export async function POST(request: Request) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json({ detail: 'Multipart form data is required.' }, { status: 400 });
  }

  const body = await request.formData();
  const response = await fetchBackendFromServer(
    '/api/v1/vendor/compliance-documents',
    {
      method: 'POST',
      body,
    },
    token
  );
  return jsonProxy(response, 'Failed to submit compliance document.');
}

import { NextResponse } from 'next/server';
import { fetchBackendFromServer } from '@/lib/server-backend';

async function buildProxyResponse(response: Response) {
  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!rawBody) {
    return new NextResponse(null, { status: response.status });
  }
  if (contentType.includes('application/json')) {
    try {
      return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
    } catch {
      return NextResponse.json(
        { detail: 'Service returned an invalid response.' },
        { status: 502 },
      );
    }
  }
  return NextResponse.json(
    { detail: rawBody || response.statusText || 'Request failed.' },
    { status: response.status },
  );
}

// Public — no auth. The token in the URL/body is the credential.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  if (!token) {
    return NextResponse.json({ detail: 'Survey token is required.' }, { status: 400 });
  }
  const response = await fetchBackendFromServer(
    `/api/v1/survey?token=${encodeURIComponent(token)}`,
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
  const response = await fetchBackendFromServer('/api/v1/survey/submit', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return buildProxyResponse(response);
}

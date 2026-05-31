import { NextResponse } from 'next/server';
import { fetchBackendFromServer } from '@/lib/server-backend';

export async function POST(request: Request) {
  const body = await request.json();
  let response: Response;

  try {
    response = await fetchBackendFromServer('/api/v1/auth/forgot-password/reset', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch {
    return NextResponse.json(
      { detail: 'Password reset completion is unavailable. Please try again.' },
      { status: 502 }
    );
  }

  if (response.status === 204) {
    return new NextResponse(null, { status: 204 });
  }

  const payload = await parseJsonSafely<{ detail?: string }>(response);
  return NextResponse.json(
    payload ?? { detail: 'Password reset completion returned an invalid response.' },
    { status: response.status }
  );
}

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

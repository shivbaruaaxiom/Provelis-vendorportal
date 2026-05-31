import { NextResponse } from 'next/server';
import { fetchBackendFromServer } from '@/lib/server-backend';

export async function POST(request: Request) {
  const body = await request.json();
  let response: Response;

  try {
    response = await fetchBackendFromServer('/api/v1/auth/forgot-password/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch {
    return NextResponse.json(
      { detail: 'Password reset verification is unavailable. Please try again.' },
      { status: 502 }
    );
  }

  const payload = await parseJsonSafely<{
    reset_token?: string;
    expires_in?: number;
    detail?: string;
  }>(response);

  return NextResponse.json(
    payload ?? { detail: 'Password reset verification returned an invalid response.' },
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

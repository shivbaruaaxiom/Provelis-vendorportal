import { NextResponse } from 'next/server';
import {
  BackendTimeoutError,
  fetchBackendFromServer,
  getAuthTokenFromCookies,
  readBackendError,
} from '@/lib/server-backend';

interface ProxyQuickbooksRequestOptions {
  timeoutMs?: number;
}

export async function proxyAxiomQuickbooksRequest(
  path: string,
  init?: RequestInit,
  options?: ProxyQuickbooksRequestOptions
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  let response: Response;
  try {
    response = await fetchBackendFromServer(path, init, token, options?.timeoutMs);
  } catch (error) {
    if (error instanceof BackendTimeoutError) {
      return NextResponse.json(
        { detail: 'QuickBooks request timed out. The sync may still finish in the backend; refresh the monitor to check the latest run.' },
        { status: 504 }
      );
    }

    return NextResponse.json(
      { detail: 'Unable to reach the backend QuickBooks service.' },
      { status: 502 }
    );
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('application/json')) {
    const detail = await readBackendError(response, 'QuickBooks request failed.');
    return NextResponse.json({ detail }, { status: response.status });
  }

  const payload = await response.json().catch(() => null);
  if (payload === null) {
    return NextResponse.json(
      { detail: 'Backend returned an empty QuickBooks response.' },
      { status: response.status }
    );
  }

  return NextResponse.json(payload, { status: response.status });
}

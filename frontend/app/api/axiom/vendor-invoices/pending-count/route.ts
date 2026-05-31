import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

interface PendingInvoice {
  invoice_id: string;
  status?: string | null;
}

const REVIEW_REQUIRED_STATUSES = new Set([
  'SUBMITTED',
  'UNDER_VALIDATION',
  'VALIDATED',
  'EXCEPTION',
]);

export async function GET() {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/vendor-invoices/pending',
    { method: 'GET' },
    token
  );

  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!response.ok) {
    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        return NextResponse.json(JSON.parse(rawBody) as unknown, { status: response.status });
      } catch {
        return NextResponse.json(
          { detail: rawBody || 'Failed to load pending invoice count.' },
          { status: response.status }
        );
      }
    }

    return NextResponse.json(
      { detail: rawBody || response.statusText || 'Failed to load pending invoice count.' },
      { status: response.status }
    );
  }

  if (!rawBody) {
    return NextResponse.json({ pending_count: 0 });
  }

  if (!contentType.includes('application/json')) {
    return NextResponse.json({ pending_count: 0 });
  }

  try {
    const payload = JSON.parse(rawBody) as { invoices?: PendingInvoice[] };
    const pendingCount =
      payload.invoices?.filter((invoice) =>
        REVIEW_REQUIRED_STATUSES.has((invoice.status ?? '').toUpperCase())
      ).length ?? 0;
    return NextResponse.json({ pending_count: pendingCount });
  } catch {
    return NextResponse.json({ pending_count: 0 });
  }
}

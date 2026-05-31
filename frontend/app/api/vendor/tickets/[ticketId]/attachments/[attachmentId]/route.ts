import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(
  request: Request,
  context: { params: Promise<{ ticketId: string; attachmentId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { ticketId, attachmentId } = await context.params;
  const response = await fetchBackendFromServer(
    `/api/v1/vendor/tickets/${ticketId}/attachments/${attachmentId}`,
    {
      method: 'GET',
      headers: { Accept: '*/*' },
    },
    token
  );

  const buffer = await response.arrayBuffer();
  const headers = new Headers();
  const contentType = response.headers.get('content-type');
  const contentDisposition = response.headers.get('content-disposition');
  const dispositionMode =
    new URL(request.url).searchParams.get('download') === '1' ? 'attachment' : 'inline';

  if (contentType) {
    headers.set('Content-Type', contentType);
  }
  if (contentDisposition) {
    headers.set(
      'Content-Disposition',
      contentDisposition.replace(/^attachment/i, dispositionMode)
    );
  }

  return new NextResponse(buffer, {
    status: response.status,
    headers,
  });
}

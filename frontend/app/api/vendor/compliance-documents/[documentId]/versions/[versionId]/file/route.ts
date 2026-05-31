import { NextResponse } from 'next/server';
import { fetchBackendFromServer, getAuthTokenFromCookies } from '@/lib/server-backend';

export async function GET(
  request: Request,
  context: { params: Promise<{ documentId: string; versionId: string }> }
) {
  const token = await getAuthTokenFromCookies();
  if (!token) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const { documentId, versionId } = await context.params;
  const isDownload = new URL(request.url).searchParams.get('download') === '1' ? 1 : 0;

  const response = await fetchBackendFromServer(
    `/api/v1/vendor/compliance-documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/file?download=${isDownload}`,
    { method: 'GET', headers: { Accept: '*/*' } },
    token
  );

  const buffer = await response.arrayBuffer();
  const headers = new Headers();
  const contentType = response.headers.get('content-type');
  const contentDisposition = response.headers.get('content-disposition');

  if (contentType) headers.set('Content-Type', contentType);
  if (contentDisposition) headers.set('Content-Disposition', contentDisposition);

  return new NextResponse(buffer, { status: response.status, headers });
}

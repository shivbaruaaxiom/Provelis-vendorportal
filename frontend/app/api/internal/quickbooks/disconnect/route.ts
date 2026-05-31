import { proxyQuickbooksRequest } from '../_shared';

export async function POST(request: Request) {
  const environment =
    new URL(request.url).searchParams.get('environment') ?? 'sandbox';
  return proxyQuickbooksRequest(
    `/api/v1/integrations/qb/disconnect?environment=${encodeURIComponent(
      environment
    )}`,
    {
      method: 'POST',
      body: '{}',
    }
  );
}

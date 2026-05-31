import { proxyQuickbooksRequest } from '../_shared';

export async function GET(request: Request) {
  const environment =
    new URL(request.url).searchParams.get('environment') ?? 'sandbox';
  return proxyQuickbooksRequest(
    `/api/v1/integrations/qb/connect?response_mode=json&environment=${encodeURIComponent(
      environment
    )}`
  );
}

import { proxyQuickbooksRequest } from '../_shared';

export async function GET() {
  return proxyQuickbooksRequest('/api/v1/integrations/qb/monitor');
}

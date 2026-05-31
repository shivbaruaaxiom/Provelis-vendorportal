import { proxyAxiomQuickbooksRequest } from '../_shared';

export async function GET() {
  return proxyAxiomQuickbooksRequest('/api/v1/integrations/qb/monitor');
}

import { proxyAxiomQuickbooksRequest } from '../../_shared';

export async function POST() {
  return proxyAxiomQuickbooksRequest('/api/v1/integrations/qb/scheduler/start', {
    method: 'POST',
  });
}

import { proxyQuickbooksRequest } from '../../_shared';

const QUICKBOOKS_SYNC_TIMEOUT_MS = 300000;

export async function POST() {
  return proxyQuickbooksRequest(
    '/api/v1/integrations/qb/sync/purchase-orders',
    {
      method: 'POST',
    },
    { timeoutMs: QUICKBOOKS_SYNC_TIMEOUT_MS }
  );
}

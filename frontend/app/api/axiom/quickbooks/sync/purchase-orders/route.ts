import { proxyAxiomQuickbooksRequest } from '../../_shared';

const QUICKBOOKS_SYNC_TIMEOUT_MS = 300000;

export async function POST(request: Request) {
  const fullSync = new URL(request.url).searchParams.get('full_sync') === 'true';
  return proxyAxiomQuickbooksRequest(
    `/api/v1/integrations/qb/sync/purchase-orders${fullSync ? '?full_sync=true' : ''}`,
    {
      method: 'POST',
    },
    { timeoutMs: QUICKBOOKS_SYNC_TIMEOUT_MS }
  );
}

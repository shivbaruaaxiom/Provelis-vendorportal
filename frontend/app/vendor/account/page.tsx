import { VendorAccountClient } from '@/features/account/vendor/components/vendor-account-client';
import { loadVendorAccount, loadVendorChangeRequests } from '@/lib/account-changes';

export default async function VendorAccountPage() {
  const [{ account, error: accountError }, { requests }] = await Promise.all([
    loadVendorAccount(),
    loadVendorChangeRequests(),
  ]);

  return (
    <VendorAccountClient account={account} requests={requests} loadError={accountError} />
  );
}

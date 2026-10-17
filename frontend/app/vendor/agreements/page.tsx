import { ensureTable, getOpenInvitesByVendor, getSubmissionsByVendor } from '@/lib/aca/db';
import { getAcaSession } from '@/lib/aca/sign-auth';
import {
  AcaAgreementsTable,
  type AcaAgreementRow,
} from '@/components/aca/aca-agreements-table';
import {
  VendorPendingInvites,
  type VendorPendingInvite,
} from '@/components/aca/vendor-pending-invites';
import { VendorStartAgreementButton } from '@/components/aca/vendor-start-agreement-button';

// Vendor-facing "my agreements" list. Gated by app/vendor/layout.tsx →
// requireSession('vendor'); strictly scoped to the caller's vendor_id so a
// vendor only ever sees their own agreements.
export const dynamic = 'force-dynamic';

export default async function VendorAgreementsPage() {
  const session = await getAcaSession();
  const vendorId = session?.vendorId;

  let rows: Awaited<ReturnType<typeof getSubmissionsByVendor>> = [];
  let openInvites: Awaited<ReturnType<typeof getOpenInvitesByVendor>> = [];
  let dbError = false;
  if (vendorId) {
    try {
      await ensureTable();
      [rows, openInvites] = await Promise.all([
        getSubmissionsByVendor(vendorId),
        getOpenInvitesByVendor(vendorId),
      ]);
    } catch (err) {
      console.error('[vendor/agreements] DB error:', err);
      dbError = true;
    }
  }

  const pendingInvites: VendorPendingInvite[] = openInvites.map((inv) => ({
    id: inv.id,
    templateName: inv.templateName,
    createdAt: inv.createdAt ? new Date(inv.createdAt).toISOString() : null,
  }));

  const tableRows: AcaAgreementRow[] = rows.map((r) => ({
    id: r.id,
    companyName: r.companyName,
    ssaNumber: r.ssaNumber,
    signatoryName: r.signatoryName,
    signatoryEmail: r.signatoryEmail,
    status: r.status,
    submittedAt: r.submittedAt ? new Date(r.submittedAt).toISOString() : null,
    completedAt: r.completedAt ? new Date(r.completedAt).toISOString() : null,
    hasPdf: r.hasPdf,
  }));

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Agreements</h1>
          <p className="text-xs text-muted-foreground">Sign and track your agreements</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-xs text-muted-foreground tabular-nums">
            Total <span className="font-semibold text-foreground">{tableRows.length}</span>
          </div>
          <VendorStartAgreementButton />
        </div>
      </div>

      <VendorPendingInvites invites={pendingInvites} />

      {dbError ? (
        <div className="border-l-2 border-l-destructive bg-card p-3 text-sm">
          <span className="font-medium text-destructive">Error · </span>
          Unable to load your agreements — please refresh or contact support.
        </div>
      ) : tableRows.length === 0 && pendingInvites.length === 0 ? (
        <div className="border border-border bg-card py-16 text-center">
          <p className="text-sm text-muted-foreground">No agreements yet.</p>
          <p className="mt-1 text-xs text-muted-foreground/70">
            When Axiom requests a signature, it will appear here.
          </p>
        </div>
      ) : tableRows.length > 0 ? (
        <AcaAgreementsTable rows={tableRows} />
      ) : null}
    </div>
  );
}

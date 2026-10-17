import { ensureTable, getAllSubmissions } from '@/lib/aca/db';
import {
  AcaAgreementsTable,
  type AcaAgreementRow,
} from '@/components/aca/aca-agreements-table';
import { InviteVendorDialog } from '@/components/aca/invite-vendor-dialog';

// Reads directly from the shared Postgres via the ACA pool (the quarantined
// direct-DB path). Access is gated by app/axiom/layout.tsx → requireSession('axiom'),
// so only authenticated Axiom internal users reach this page.
export const dynamic = 'force-dynamic';

export default async function AxiomAgreementsPage() {
  let rows: Awaited<ReturnType<typeof getAllSubmissions>> = [];
  let dbError = false;
  try {
    await ensureTable();
    rows = await getAllSubmissions();
  } catch (err) {
    console.error('[aca/agreements] DB error:', err);
    dbError = true;
  }

  const stats = {
    total: rows.length,
    pending: rows.filter((r) => r.status === 'pending').length,
    amendment: rows.filter(
      (r) => r.status === 'amendment_requested' || r.status === 'amendment_submitted',
    ).length,
    signed: rows.filter(
      (r) => r.status === 'completed' || r.status === 'signed_with_amendment',
    ).length,
  };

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
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold tracking-tight">Agreements</h1>
        <div className="flex items-center gap-4">
          {/* One-line KPI bar (per density preference — no big-number panels) */}
          <div className="flex items-center gap-4 text-xs text-muted-foreground tabular-nums">
            <span>Total <span className="font-semibold text-foreground">{stats.total}</span></span>
            <span>Awaiting <span className="font-semibold text-foreground">{stats.pending}</span></span>
            <span>Amendments <span className="font-semibold text-foreground">{stats.amendment}</span></span>
            <span>Signed <span className="font-semibold text-foreground">{stats.signed}</span></span>
          </div>
          <InviteVendorDialog />
        </div>
      </div>

      {dbError ? (
        <div className="border-l-2 border-l-destructive bg-card p-3 text-sm">
          <span className="font-medium text-destructive">Error · </span>
          Unable to load agreements — please refresh or contact support.
        </div>
      ) : tableRows.length === 0 ? (
        <div className="border border-border bg-card py-16 text-center">
          <p className="text-sm text-muted-foreground">No agreements yet.</p>
          <p className="mt-1 text-xs text-muted-foreground/70">
            Invite a vendor to get started.
          </p>
        </div>
      ) : (
        <AcaAgreementsTable rows={tableRows} />
      )}
    </div>
  );
}

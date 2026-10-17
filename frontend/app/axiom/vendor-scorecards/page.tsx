import { Card } from '@/components/ui/card';
import { ScorecardUsersCell } from '@/features/scorecards/axiom/components/scorecard-users-cell';
import { loadVendorScorecards, type VendorScorecard } from '@/lib/vendor-scorecards';

function gradeFor(score: number | null) {
  if (score === null) {
    return {
      label: 'No data',
      chip: 'border-border bg-muted text-muted-foreground',
      bar: 'bg-muted-foreground/30',
    };
  }
  if (score >= 0.9) {
    return {
      label: 'Excellent',
      chip: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      bar: 'bg-emerald-500',
    };
  }
  if (score >= 0.75) {
    return { label: 'Good', chip: 'border-sky-200 bg-sky-50 text-sky-700', bar: 'bg-sky-500' };
  }
  if (score >= 0.5) {
    return {
      label: 'Fair',
      chip: 'border-amber-200 bg-amber-50 text-amber-700',
      bar: 'bg-amber-500',
    };
  }
  return { label: 'Needs attention', chip: 'border-red-200 bg-red-50 text-red-700', bar: 'bg-red-500' };
}

/** Inline metric — percentage, bar, and caption share one line. */
function Metric({ rate, caption }: { rate: number | null; caption: string }) {
  const pct = rate === null ? null : Math.round(rate * 100);
  const { bar } = gradeFor(rate);
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="w-9 text-right text-sm font-semibold tabular-nums text-foreground">
        {pct === null ? '—' : `${pct}%`}
      </span>
      <div className="h-1 w-14 shrink-0 overflow-hidden bg-muted">
        <div className={`h-full ${bar}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
      <span className="max-w-[14rem] truncate text-[11px] text-muted-foreground" title={caption}>
        {caption}
      </span>
    </div>
  );
}

function sortWorstFirst(a: VendorScorecard, b: VendorScorecard) {
  const sa = a.overall_score;
  const sb = b.overall_score;
  if (sa === null && sb === null) return (a.vendor_name ?? '').localeCompare(b.vendor_name ?? '');
  if (sa === null) return 1;
  if (sb === null) return -1;
  return sa - sb;
}

export default async function VendorScorecardsPage() {
  const { scorecards, error } = await loadVendorScorecards();
  const ordered = [...scorecards].sort(sortWorstFirst);

  const scored = scorecards.filter((c) => c.overall_score !== null);
  const avgScore =
    scored.length > 0
      ? Math.round(
          (scored.reduce((acc, c) => acc + (c.overall_score ?? 0), 0) / scored.length) * 100,
        )
      : null;
  const needsAttention = scored.filter((c) => (c.overall_score ?? 0) < 0.5).length;
  const summary: { label: string; value: string; accent?: string }[] = [
    { label: 'Vendors', value: String(scorecards.length) },
    { label: 'Scored', value: String(scored.length) },
    { label: 'Avg score', value: avgScore === null ? '—' : `${avgScore}%` },
    {
      label: 'Needs attention',
      value: String(needsAttention),
      accent: needsAttention > 0 ? 'text-red-600' : undefined,
    },
  ];

  return (
    <div className="space-y-3">
      {error ? (
        <Card className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error}
        </Card>
      ) : null}

      {/* Summary strip — one line, label + value inline, hairline-divided */}
      <div className="flex flex-wrap items-stretch border border-border bg-card">
        {summary.map((s) => (
          <div
            key={s.label}
            className="flex items-baseline gap-2 border-r border-border px-3 py-2 last:border-r-0"
          >
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {s.label}
            </span>
            <span className={`text-sm font-bold tabular-nums ${s.accent ?? 'text-foreground'}`}>
              {s.value}
            </span>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Vendor</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Overall</th>
                <th className="px-3 py-2">Invoice accuracy</th>
                <th className="px-3 py-2">Compliance health</th>
                <th className="px-3 py-2 text-center">Candidates</th>
                <th className="px-3 py-2">Users</th>
              </tr>
            </thead>
            <tbody>
              {ordered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    No vendors to score yet.
                  </td>
                </tr>
              ) : (
                ordered.map((card) => {
                  const grade = gradeFor(card.overall_score);
                  return (
                    <tr
                      key={card.vendor_id}
                      className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30"
                    >
                      <td className="max-w-[16rem] truncate px-3 py-2 font-semibold text-foreground">
                        {card.vendor_name ?? 'Unnamed vendor'}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-block bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          {card.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="w-7 text-right text-sm font-semibold tabular-nums text-foreground">
                            {card.overall_score === null
                              ? '—'
                              : Math.round(card.overall_score * 100)}
                          </span>
                          <span
                            className={`inline-flex border px-2 py-0.5 text-[11px] font-medium ${grade.chip}`}
                          >
                            {grade.label}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Metric
                          rate={card.invoice_accuracy_rate}
                          caption={`${card.invoices_with_exceptions} of ${card.total_invoices} flagged`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <Metric
                          rate={card.compliance_health_rate}
                          caption={[
                            `${card.approved_documents}/${card.required_documents} approved`,
                            card.compliance_issues > 0 ? `${card.compliance_issues} issue(s)` : null,
                            card.pending_documents > 0 ? `${card.pending_documents} pending` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        />
                      </td>
                      <td className="px-3 py-2 text-center text-sm font-semibold tabular-nums text-foreground">
                        {card.candidate_count}
                      </td>
                      <td className="px-3 py-2">
                        <ScorecardUsersCell users={card.users} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

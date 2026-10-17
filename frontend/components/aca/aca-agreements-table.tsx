import Link from 'next/link';
import { Download } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface AcaAgreementRow {
  id: number;
  companyName: string;
  ssaNumber: string | null;
  signatoryName: string;
  signatoryEmail: string;
  status: string;
  submittedAt: string | null;
  completedAt: string | null;
  hasPdf: boolean;
}

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

const STATUS_META: Record<string, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Awaiting supplier', variant: 'secondary' },
  amendment_requested: { label: 'Amendment requested', variant: 'destructive' },
  amendment_submitted: { label: 'Amendment submitted', variant: 'outline' },
  completed: { label: 'Fully signed', variant: 'default' },
  signed_with_amendment: { label: 'Signed (amended)', variant: 'default' },
};

function statusMeta(status: string) {
  return STATUS_META[status] ?? { label: status, variant: 'outline' as BadgeVariant };
}

function fmtDate(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function AcaAgreementsTable({ rows }: { rows: AcaAgreementRow[] }) {
  return (
    <div className="border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Company</TableHead>
            <TableHead>SSA #</TableHead>
            <TableHead>Signatory</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Submitted</TableHead>
            <TableHead>Completed</TableHead>
            <TableHead className="text-right">Document</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const meta = statusMeta(r.status);
            return (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.companyName}</TableCell>
                <TableCell className="tabular-nums">{r.ssaNumber ?? '—'}</TableCell>
                <TableCell>
                  <span className="block">{r.signatoryName}</span>
                  <span className="block text-xs text-muted-foreground">{r.signatoryEmail}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={meta.variant}>{meta.label}</Badge>
                </TableCell>
                <TableCell className="tabular-nums">{fmtDate(r.submittedAt)}</TableCell>
                <TableCell className="tabular-nums">{fmtDate(r.completedAt)}</TableCell>
                <TableCell className="text-right">
                  {r.hasPdf ? (
                    <Link
                      href={`/api/aca/agreements/${r.id}`}
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                      prefetch={false}
                    >
                      <Download className="size-3.5" />
                      Download
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

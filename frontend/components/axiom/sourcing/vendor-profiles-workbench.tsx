'use client';

import { useMemo, useState } from 'react';
import { Search, Pencil } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  useUpdateVendorProfile,
  useVendorProfiles,
} from '@/features/sourcing/axiom/hooks/use-vendor-profiles';
import { type VendorProfile } from '@/features/sourcing/axiom/types';

function Tags({ values, tone }: { values: string[]; tone: 'primary' | 'muted' }) {
  if (values.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  const cls =
    tone === 'primary'
      ? 'bg-primary/10 text-primary'
      : 'bg-muted text-muted-foreground';
  return (
    <div className="flex flex-wrap gap-1">
      {values.map((v) => (
        <span key={v} className={`inline-block px-1.5 py-0.5 text-[10px] font-medium ${cls}`}>
          {v}
        </span>
      ))}
    </div>
  );
}

function splitTags(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function EditProfileDialog({
  profile,
  open,
  onOpenChange,
}: {
  profile: VendorProfile | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const update = useUpdateVendorProfile();
  const [specializations, setSpecializations] = useState('');
  const [industries, setIndustries] = useState('');
  const [description, setDescription] = useState('');

  // Reset fields when a new profile is opened.
  const [lastId, setLastId] = useState<string | null>(null);
  if (profile && profile.vendor_id !== lastId) {
    setLastId(profile.vendor_id);
    setSpecializations(profile.specializations.join(', '));
    setIndustries(profile.industries.join(', '));
    setDescription(profile.description ?? '');
  }

  if (!profile) return null;

  function handleSave() {
    if (!profile) return;
    update.mutate(
      {
        vendorId: profile.vendor_id,
        payload: {
          specializations: splitTags(specializations),
          industries: splitTags(industries),
          description: description.trim() || null,
        },
      },
      { onSuccess: () => onOpenChange(false) }
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{profile.vendor_name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Specializations (comma-separated)
            </label>
            <Input
              className="mt-1"
              placeholder="e.g. DevOps, Kubernetes, SAP FICO"
              value={specializations}
              onChange={(e) => setSpecializations(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Industries (comma-separated)
            </label>
            <Input
              className="mt-1"
              placeholder="e.g. Healthcare, Finance"
              value={industries}
              onChange={(e) => setIndustries(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Description
            </label>
            <Textarea
              className="mt-1"
              rows={3}
              placeholder="Short description of what this vendor supplies."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={update.isPending}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={update.isPending}>
            {update.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-4" /> Saving…
              </span>
            ) : (
              'Save profile'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VendorProfilesWorkbench({ initialData }: { initialData?: VendorProfile[] }) {
  const { data, isFetching } = useVendorProfiles(initialData);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<VendorProfile | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const profiles = data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      [p.vendor_name, ...p.specializations, ...p.industries, p.description ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [profiles, search]);

  const profiled = profiles.filter((p) => p.specializations.length > 0 || p.industries.length > 0).length;

  function openEdit(p: VendorProfile) {
    setEditing(p);
    setDialogOpen(true);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 border border-border bg-muted/40 px-3 py-1.5 text-sm">
            <span className="font-semibold tabular-nums text-foreground">{profiled}</span>
            <span className="text-muted-foreground">of {profiles.length} profiled</span>
          </span>
          {isFetching ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-3.5" /> Refreshing…
            </span>
          ) : null}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search vendors, tags..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Vendor</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Specializations</th>
                <th className="px-3 py-2">Industries</th>
                <th className="px-3 py-2 text-center">Candidates</th>
                <th className="px-3 py-2 text-right">Edit</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                    No vendors match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={p.vendor_id}
                    className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/30"
                  >
                    <td className="max-w-[16rem] truncate px-3 py-2 font-semibold text-foreground">
                      {p.vendor_name}
                    </td>
                    <td
                      className="max-w-[14rem] truncate px-3 py-2 text-muted-foreground"
                      title={p.has_email ? (p.email ?? undefined) : undefined}
                    >
                      {p.has_email ? p.email : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <Tags values={p.specializations} tone="primary" />
                    </td>
                    <td className="px-3 py-2">
                      <Tags values={p.industries} tone="muted" />
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums text-muted-foreground">
                      {p.candidate_count}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => openEdit(p)}
                      >
                        <Pencil className="mr-1 size-3.5" /> Edit
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <EditProfileDialog profile={editing} open={dialogOpen} onOpenChange={setDialogOpen} />
    </div>
  );
}

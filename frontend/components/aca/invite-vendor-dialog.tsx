'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2, UserPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { listAxiomVendors } from '@/features/vendors/axiom/api/list-axiom-vendors';
import type { AxiomVendorListItem } from '@/features/vendors/axiom/types';

export function InviteVendorDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [vendors, setVendors] = useState<AxiomVendorListItem[]>([]);
  const [loadingVendors, setLoadingVendors] = useState(false);
  const [vendorId, setVendorId] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && vendors.length === 0) {
      setLoadingVendors(true);
      try {
        const list = await listAxiomVendors();
        setVendors(list.filter((v) => v.status === 'ACTIVE'));
      } catch {
        toast.error('Failed to load vendors.');
      } finally {
        setLoadingVendors(false);
      }
    }
  }

  function onVendorChange(id: string) {
    setVendorId(id);
    // Prefill the signatory email from the vendor's QuickBooks primary email.
    const v = vendors.find((x) => x.vendor_id === id);
    if (v?.qb_primary_email && !email) setEmail(v.qb_primary_email);
  }

  async function submit() {
    if (!vendorId) {
      toast.error('Select a vendor.');
      return;
    }
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      toast.error('Enter a valid signatory email.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(withBasePath('/api/aca/invites'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplierEmail: trimmed, vendorId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to create the request.');
        return;
      }
      toast.success('Signature request sent to the vendor.');
      setOpen(false);
      setVendorId('');
      setEmail('');
      router.refresh();
    } catch {
      toast.error('Failed to create the request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus className="mr-1 size-3.5" />
          Invite vendor to sign
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a signature</DialogTitle>
          <DialogDescription>
            Ask a vendor to sign a Supplier Services Agreement. It appears in their
            portal under Agreements; they can sign it without leaving the portal.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="aca-invite-vendor">Vendor</Label>
            <Select value={vendorId} onValueChange={onVendorChange} disabled={loadingVendors}>
              <SelectTrigger id="aca-invite-vendor" className="w-full">
                <SelectValue placeholder={loadingVendors ? 'Loading vendors…' : 'Select a vendor'} />
              </SelectTrigger>
              <SelectContent>
                {vendors.map((v) => (
                  <SelectItem key={v.vendor_id} value={v.vendor_id}>
                    {v.vendor_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="aca-invite-email">Signatory email</Label>
            <Input
              id="aca-invite-email"
              type="email"
              placeholder="signatory@vendor.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Recorded on the agreement and used if an email copy is sent.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="mr-1 size-3.5 animate-spin" /> Sending…
              </>
            ) : (
              'Send request'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';

import { withBasePath } from '@/lib/base-path';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, MessageSquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useNotifications } from '@/lib/notifications-context';

interface AxiomInvoiceReviewActionsProps {
  invoiceId: string;
  invoiceStatus: string;
  hasUnresolvedExceptions: boolean;
  linkedTicketId?: string | null;
  qbBillId?: string | null;
  /** Render buttons + hints inline on a single row (for a slim action bar). */
  compact?: boolean;
}

export function AxiomInvoiceReviewActions({
  invoiceId,
  invoiceStatus,
  hasUnresolvedExceptions,
  linkedTicketId,
  qbBillId,
  compact = false,
}: AxiomInvoiceReviewActionsProps) {
  const router = useRouter();
  const { refreshInvoiceReviewCount } = useNotifications();
  const [isApproving, setIsApproving] = useState(false);
  const [isTicketDialogOpen, setIsTicketDialogOpen] = useState(false);
  const [ticketStatus, setTicketStatus] = useState<'CORRECTION_NEEDED' | 'REJECTED'>(
    'CORRECTION_NEEDED'
  );
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const canApprove =
    !hasUnresolvedExceptions &&
    !['QB_CREATED', 'PAID', 'PARTIALLY_PAID', 'CLOSED'].includes(invoiceStatus);

  function isAlreadyProcessedApprovalMessage(message: string | undefined) {
    const normalized = (message ?? '').toLowerCase();
    return (
      normalized.includes('already has a quickbooks bill') ||
      normalized.includes('already been processed')
    );
  }

  async function handleApprove() {
    setActionError(null);
    setIsApproving(true);
    try {
      const response = await fetch(withBasePath(`/api/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/approve`), {
        method: 'POST',
      });
      const payload = (await response.json().catch(() => null)) as { detail?: string } | null;
      if (!response.ok) {
        if (!isAlreadyProcessedApprovalMessage(payload?.detail)) {
          throw new Error(payload?.detail ?? 'Failed to approve invoice.');
        }
      }

      try {
        await refreshInvoiceReviewCount();
      } catch {
        // Ignore refresh errors when the approval itself succeeded.
      }
      router.refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Failed to approve invoice.');
    } finally {
      setIsApproving(false);
    }
  }

  async function handleCreateTicket() {
    setTicketError(null);
    if (ticketMessage.trim().length === 0) {
      setTicketError('A vendor-visible message is required.');
      return;
    }

    setIsSubmittingTicket(true);
    try {
      const response = await fetch(withBasePath(`/api/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/ticket`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message_text: ticketMessage.trim(),
          invoice_status: ticketStatus,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { detail?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.detail ?? 'Failed to create invoice ticket.');
      }
      setIsTicketDialogOpen(false);
      setTicketMessage('');
      await refreshInvoiceReviewCount();
      router.refresh();
    } catch (error) {
      setTicketError(
        error instanceof Error ? error.message : 'Failed to create invoice ticket.'
      );
    } finally {
      setIsSubmittingTicket(false);
    }
  }

  return (
    <>
      <div
        className={
          compact
            ? 'flex flex-wrap items-center gap-x-3 gap-y-2'
            : 'space-y-3'
        }
      >
        <div className="flex flex-wrap gap-2">
          <Button
            size={compact ? 'sm' : 'default'}
            onClick={handleApprove}
            disabled={!canApprove || isApproving}
          >
            {isApproving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Approve invoice
          </Button>
          <Button
            size={compact ? 'sm' : 'default'}
            variant="secondary"
            onClick={() => {
              setTicketError(null);
              setIsTicketDialogOpen(true);
            }}
          >
            <MessageSquarePlus className="mr-2 h-4 w-4" />
            {linkedTicketId ? 'Update ticket' : 'Raise ticket'}
          </Button>
          {qbBillId ? (
            <Button asChild size={compact ? 'sm' : 'default'} variant="outline">
              <Link href={`/axiom/bills/${encodeURIComponent(qbBillId)}`}>View bill</Link>
            </Button>
          ) : null}
        </div>
        {actionError ? (
          <p className="text-sm text-destructive">{actionError}</p>
        ) : null}
        {hasUnresolvedExceptions ? (
          <p className="text-xs text-muted-foreground">
            Resolve or approve all exception lines before approving.
          </p>
        ) : null}
        {qbBillId ? (
          <p className="text-xs text-muted-foreground">
            Already billed in QuickBooks: {qbBillId}.
          </p>
        ) : null}
      </div>

      <Dialog open={isTicketDialogOpen} onOpenChange={setIsTicketDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{linkedTicketId ? 'Update invoice ticket' : 'Create invoice ticket'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Invoice outcome</p>
              <Select
                value={ticketStatus}
                onValueChange={(value: 'CORRECTION_NEEDED' | 'REJECTED') => setTicketStatus(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CORRECTION_NEEDED">Correction needed</SelectItem>
                  <SelectItem value="REJECTED">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Vendor message</p>
              <Textarea
                value={ticketMessage}
                onChange={(event) => setTicketMessage(event.target.value)}
                placeholder="Explain what the vendor needs to correct or why the invoice is rejected."
                rows={6}
              />
            </div>
            {ticketError ? <p className="text-sm text-destructive">{ticketError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsTicketDialogOpen(false)} disabled={isSubmittingTicket}>
              Cancel
            </Button>
            <Button onClick={handleCreateTicket} disabled={isSubmittingTicket}>
              {isSubmittingTicket ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {linkedTicketId ? 'Send update' : 'Create ticket'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface AxiomInvoiceLineApproveButtonProps {
  invoiceId: string;
  invoiceLineId: string;
  disabled?: boolean;
}

export function AxiomInvoiceLineApproveButton({
  invoiceId,
  invoiceLineId,
  disabled = false,
}: AxiomInvoiceLineApproveButtonProps) {
  const router = useRouter();
  const { refreshInvoiceReviewCount } = useNotifications();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleApprove() {
    setError(null);
    setIsSubmitting(true);
    try {
      const response = await fetch(
        `/api/axiom/vendor-invoices/${encodeURIComponent(invoiceId)}/lines/${encodeURIComponent(invoiceLineId)}/approve`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        }
      );
      const payload = (await response.json().catch(() => null)) as { detail?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.detail ?? 'Failed to approve invoice line.');
      }
      await refreshInvoiceReviewCount();
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Failed to approve invoice line.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button size="sm" variant="outline" onClick={handleApprove} disabled={disabled || isSubmitting}>
        {isSubmitting ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
        Approve line
      </Button>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

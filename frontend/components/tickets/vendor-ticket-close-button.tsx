'use client';

import { useState } from 'react';
import { AlertTriangle, RotateCcw, XCircle } from 'lucide-react';
import { useCloseVendorTicket } from '@/features/tickets/vendor/hooks/use-close-vendor-ticket';
import { useReopenVendorTicket } from '@/features/tickets/vendor/hooks/use-reopen-vendor-ticket';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

interface VendorTicketCloseButtonProps {
  ticketId: string;
  ticketStatus: string;
  variant?: 'panel' | 'inline' | 'button';
}

export function VendorTicketCloseButton({
  ticketId,
  ticketStatus,
  variant = 'panel',
}: VendorTicketCloseButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isClosed = ticketStatus === 'CLOSED';
  const closeMutation = useCloseVendorTicket(ticketId);
  const reopenMutation = useReopenVendorTicket(ticketId);

  async function handleAction() {
    setError(null);
    setIsSubmitting(true);

    try {
      if (isClosed) {
        await reopenMutation.mutateAsync();
      } else {
        await closeMutation.mutateAsync();
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : `Failed to ${isClosed ? 'reopen' : 'close'} ticket.`,
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const dialog = (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {isClosed ? 'Confirm ticket reopen' : 'Confirm ticket closure'}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {isClosed
            ? 'This will reopen the ticket and move it back to Axiom for review.'
            : 'This will mark the ticket as closed for both sides. Use this only if the issue is fully resolved.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={isSubmitting}>
          {isClosed ? 'Keep ticket closed' : 'Keep ticket open'}
        </AlertDialogCancel>
        <AlertDialogAction disabled={isSubmitting} onClick={handleAction}>
          {isSubmitting
            ? isClosed
              ? 'Reopening...'
              : 'Closing...'
            : isClosed
              ? 'Reopen Ticket'
              : 'Confirm & Close'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );

  // ── Button-only variant — bare destructive button for header use ─────────
  if (variant === 'button') {
    return (
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant={isClosed ? 'default' : 'destructive'}
            disabled={isSubmitting}
            className="gap-1.5"
          >
            {isClosed ? (
              <RotateCcw className="size-3.5" />
            ) : (
              <XCircle className="size-3.5" />
            )}
            {isSubmitting
              ? isClosed
                ? 'Reopening...'
                : 'Closing...'
              : isClosed
                ? 'Reopen ticket'
                : 'Close ticket'}
          </Button>
        </AlertDialogTrigger>
        {dialog}
      </AlertDialog>
    );
  }

  // ── Inline variant — slim strip suitable for hero footers ─────────────────
  if (variant === 'inline') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          {isClosed ? (
            <RotateCcw className="size-3.5 text-amber-600 dark:text-amber-400" />
          ) : (
            <AlertTriangle className="size-3.5 text-muted-foreground" />
          )}
          <p className="text-foreground/80">
            {isClosed
              ? 'Reopening moves this ticket back to Axiom.'
              : 'Close only when the issue is fully resolved.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {error && (
            <span className="text-[11px] text-destructive">{error}</span>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant={isClosed ? 'default' : 'outline'}
                disabled={isSubmitting}
                className="gap-1.5"
              >
                {isClosed ? (
                  <RotateCcw className="size-3.5" />
                ) : (
                  <XCircle className="size-3.5" />
                )}
                {isSubmitting
                  ? isClosed
                    ? 'Reopening...'
                    : 'Closing...'
                  : isClosed
                    ? 'Reopen ticket'
                    : 'Close ticket'}
              </Button>
            </AlertDialogTrigger>
            {dialog}
          </AlertDialog>
        </div>
      </div>
    );
  }

  // ── Panel variant — rich card with explanatory copy ───────────────────────
  return (
    <div className="flex flex-col items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-full bg-amber-100 p-2 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
          <AlertTriangle className="size-4" />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">
            {isClosed ? 'Need to reopen this ticket?' : 'Ready to close this ticket?'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {isClosed
              ? 'Reopening moves the ticket back to Axiom so the conversation can continue.'
              : 'Close only when the issue is resolved. You can still reply instead if more work is needed.'}
          </p>
        </div>
      </div>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" size="lg" disabled={isSubmitting}>
            {isSubmitting
              ? isClosed
                ? 'Reopening...'
                : 'Closing...'
              : isClosed
                ? 'Reopen Ticket'
                : 'Confirm & Close'}
          </Button>
        </AlertDialogTrigger>
        {dialog}
      </AlertDialog>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

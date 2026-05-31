'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUpdateAxiomTicket } from '@/features/tickets/axiom/hooks/use-update-axiom-ticket';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Pencil } from 'lucide-react';
import {
  TICKET_STATUS_OPTIONS,
  type TicketListItem,
  type TicketPriority,
} from '@/lib/tickets';

interface AxiomTicketUpdateFormProps {
  ticket: TicketListItem;
}

const PRIORITY_OPTIONS = [
  { label: 'Low', value: 'LOW' },
  { label: 'Medium', value: 'NORMAL' },
  { label: 'High', value: 'HIGH' },
  { label: 'Urgent', value: 'URGENT' },
] as const;

export function AxiomTicketUpdateForm({ ticket }: AxiomTicketUpdateFormProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(ticket.status);
  const [priority, setPriority] = useState(ticket.priority);
  const [assignedTo, setAssignedTo] = useState(ticket.assigned_to ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const updateMutation = useUpdateAxiomTicket(ticket.ticket_id);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await updateMutation.mutateAsync({
        status,
        priority,
        assigned_to: assignedTo.trim().length > 0 ? assignedTo.trim() : null,
      });

      setOpen(false);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to update ticket.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog 
      open={open} 
      onOpenChange={(newOpen) => {
        if (!newOpen) {
          setStatus(ticket.status);
          setPriority(ticket.priority);
          setAssignedTo(ticket.assigned_to ?? '');
          setError(null);
        }
        setOpen(newOpen);
      }}
    >
      <DialogTrigger asChild>
        <Button className="w-full sm:w-auto gap-2 select-none shadow-sm transition-all hover:shadow-md">
          <Pencil className="h-4 w-4" />
          Update Ticket
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Update ticket</DialogTitle>
          <DialogDescription>
            Change the priority, status, or assignment for this ticket.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4 pt-4" onSubmit={handleSubmit}>
          {ticket.status === 'CLOSED' && (
            <div className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground border border-border/50">
              Select any non-closed status to reopen this ticket. The reopen actor and timestamp will
              be captured in the audit trail.
            </div>
          )}

          <div className="flex flex-col gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground" htmlFor="ticket-status">
                Status
              </label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as TicketListItem['status'])}
                disabled={isSubmitting}
              >
                <SelectTrigger id="ticket-status" className="h-10 w-full bg-background transition-colors focus:ring-1">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  {TICKET_STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground" htmlFor="ticket-priority">
                Priority
              </label>
              <Select
                value={priority}
                onValueChange={(value) => setPriority(value as TicketPriority)}
                disabled={isSubmitting}
              >
                <SelectTrigger id="ticket-priority" className="h-10 w-full bg-background transition-colors focus:ring-1">
                  <SelectValue placeholder="Select priority" />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground" htmlFor="ticket-assigned-to">
                Assigned to (internal user UUID)
              </label>
              <Input
                id="ticket-assigned-to"
                value={assignedTo}
                onChange={(event) => setAssignedTo(event.target.value)}
                disabled={isSubmitting}
                placeholder="Optional"
                className="h-10 bg-background transition-colors focus-visible:ring-1"
              />
            </div>
          </div>

          {error && <p className="text-sm font-medium text-destructive">{error}</p>}

          <div className="flex justify-end pt-4">
            <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
              {isSubmitting ? 'Updating...' : 'Save updates'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

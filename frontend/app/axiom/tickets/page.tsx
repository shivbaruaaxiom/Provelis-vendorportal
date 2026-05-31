import { AxiomTicketList } from '@/components/tickets/axiom-ticket-list';

export default function AxiomTicketsPage() {
  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Axiom Support</p>
          <h1 className="mt-2 text-3xl font-semibold text-foreground">Ticket inbox</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Finance and AP users respond here when vendors raise missing PO, mismatch, payment, or
            invoice status questions.
          </p>
        </div>
      </section>

      <AxiomTicketList />
    </div>
  );
}

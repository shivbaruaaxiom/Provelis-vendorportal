import { AxiomInvoiceReviewWorkbench } from '@/components/axiom/axiom-invoice-review-workbench';
import { fetchBackendFromServer } from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

interface PendingInvoice {
  invoice_id: string;
  vendor_invoice_number: string;
  vendor_name: string | null;
  status: string;
  total_amount: number | string | null;
  submitted_at: string | null;
  line_count: number;
  exception_count: number;
  worker_names: string | null;
}

async function loadInitialPendingInvoices(): Promise<{
  invoices: PendingInvoice[];
  error: string | null;
}> {
  const token = await requireAuthToken('/axiom/invoice-review');

  const response = await fetchBackendFromServer(
    '/api/v1/axiom/vendor-invoices/pending?scope=review',
    { method: 'GET' },
    token
  );
  redirectIfUnauthorizedResponse(response, '/axiom/invoice-review');
  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!response.ok) {
    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        const payload = JSON.parse(rawBody) as { detail?: string };
        return {
          invoices: [],
          error: payload.detail?.trim() || 'Failed to load invoices needing review.',
        };
      } catch {
        return {
          invoices: [],
          error: rawBody || 'Failed to load invoices needing review.',
        };
      }
    }

    return {
      invoices: [],
      error: rawBody || 'Failed to load invoices needing review.',
    };
  }

  if (!rawBody) {
    return { invoices: [], error: null };
  }

  try {
    const payload = JSON.parse(rawBody) as { invoices?: PendingInvoice[] };
    return { invoices: payload.invoices ?? [], error: null };
  } catch {
    return { invoices: [], error: 'Failed to parse invoices needing review.' };
  }
}

export default async function AxiomInvoiceReviewPage() {
  const initialPending = await loadInitialPendingInvoices();

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Axiom Review</p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">Invoice review</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          This queue is only for invoices that still require internal review or approval.
          Once an invoice is approved or otherwise leaves the review workflow, it moves to
          invoice history.
        </p>
      </section>
      <AxiomInvoiceReviewWorkbench
        initialPendingInvoices={initialPending.invoices}
        initialPendingError={initialPending.error}
        mode="review"
      />
    </div>
  );
}

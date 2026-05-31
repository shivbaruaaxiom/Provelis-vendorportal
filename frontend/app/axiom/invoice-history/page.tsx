import { AxiomInvoiceReviewWorkbench } from '@/components/axiom/axiom-invoice-review-workbench';
import {
  BackendTimeoutError,
  fetchBackendFromServer,
} from '@/lib/server-backend';
import { redirectIfUnauthorizedResponse, requireAuthToken } from '@/lib/server-session';

interface HistoricalInvoice {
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

async function loadInvoiceHistory(): Promise<{
  invoices: HistoricalInvoice[];
  error: string | null;
}> {
  const token = await requireAuthToken('/axiom/invoice-history');

  let response: Response;
  try {
    response = await fetchBackendFromServer(
      '/api/v1/axiom/vendor-invoices/pending?scope=history',
      { method: 'GET' },
      token,
      30000,
    );
  } catch (err) {
    if (err instanceof BackendTimeoutError) {
      return {
        invoices: [],
        error:
          'Loading invoice history took too long. Try refreshing — the backend may be busy.',
      };
    }
    throw err;
  }

  redirectIfUnauthorizedResponse(response, '/axiom/invoice-history');
  const rawBody = (await response.text()).trim();
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (!response.ok) {
    if (contentType.includes('application/json') && rawBody.length > 0) {
      try {
        const payload = JSON.parse(rawBody) as { detail?: string };
        return {
          invoices: [],
          error: payload.detail?.trim() || 'Failed to load invoice history.',
        };
      } catch {
        return {
          invoices: [],
          error: rawBody || 'Failed to load invoice history.',
        };
      }
    }

    return {
      invoices: [],
      error: rawBody || 'Failed to load invoice history.',
    };
  }

  if (!rawBody) {
    return { invoices: [], error: null };
  }

  try {
    const payload = JSON.parse(rawBody) as { invoices?: HistoricalInvoice[] };
    return { invoices: payload.invoices ?? [], error: null };
  } catch {
    return { invoices: [], error: 'Failed to parse invoice history.' };
  }
}

export default async function AxiomInvoiceHistoryPage() {
  const initialHistory = await loadInvoiceHistory();

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground">Axiom Reference</p>
        <h1 className="mt-2 text-3xl font-semibold text-foreground">Invoice history</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Review approved, processed, rejected, and prior invoices without mixing them into the
          active review queue.
        </p>
      </section>
      <AxiomInvoiceReviewWorkbench
        initialPendingInvoices={initialHistory.invoices}
        initialPendingError={initialHistory.error}
        mode="history"
      />
    </div>
  );
}

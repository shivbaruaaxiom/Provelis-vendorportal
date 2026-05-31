import { QuickbooksIntegrationPanel } from '@/components/quickbooks/QuickbooksIntegrationPanel';

export default function AxiomIntegrationsPage() {
  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold text-foreground">Integrations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Connect third-party services to extend the vendor portal.
        </p>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <QuickbooksIntegrationPanel
          environment="sandbox"
          title="QuickBooks Sandbox"
          description="Test OAuth and sync setup"
        />
        <QuickbooksIntegrationPanel
          environment="production"
          title="QuickBooks Production"
          description="Live accounting connection"
        />
      </section>
    </div>
  );
}

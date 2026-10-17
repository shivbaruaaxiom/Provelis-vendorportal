import { QuickbooksIntegrationPanel } from '@/components/quickbooks/QuickbooksIntegrationPanel';

export default function AxiomIntegrationsPage() {
  return (
    <section className="grid gap-3 lg:grid-cols-2">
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
  );
}

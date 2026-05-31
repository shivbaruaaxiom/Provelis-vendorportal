import { AxiomTicketDetailClient } from '@/components/tickets/axiom-ticket-detail-client';

interface AxiomTicketDetailPageProps {
  params: Promise<{ ticketId: string }>;
}

export default async function AxiomTicketDetailPage({ params }: AxiomTicketDetailPageProps) {
  const { ticketId } = await params;
  return <AxiomTicketDetailClient ticketId={ticketId} />;
}

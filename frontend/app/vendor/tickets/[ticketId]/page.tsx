import { VendorTicketDetailClient } from '@/components/tickets/vendor-ticket-detail-client';

interface VendorTicketDetailPageProps {
  params: Promise<{ ticketId: string }>;
}

export default async function VendorTicketDetailPage({ params }: VendorTicketDetailPageProps) {
  const { ticketId } = await params;
  return <VendorTicketDetailClient ticketId={ticketId} />;
}

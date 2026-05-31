import Link from 'next/link';
import type { TicketListItem, TicketLinkResponse } from '@/lib/tickets';

interface TicketLinkedItemsProps {
  ticket: Pick<
    TicketListItem,
    | 'linked_invoice_id'
    | 'linked_invoice_number'
    | 'linked_compliance_document_id'
    | 'linked_compliance_document_label'
    | 'linked_compliance_document_version_no'
    | 'links'
  >;
  className?: string;
  getInvoiceHref?: (link: TicketLinkResponse) => string | null;
  getComplianceDocumentHref?: (link: TicketLinkResponse) => string | null;
}

export function TicketLinkedItems({
  ticket,
  className = 'text-sm text-muted-foreground',
  getInvoiceHref,
  getComplianceDocumentHref,
}: TicketLinkedItemsProps) {
  const links = ticket.links?.length ? ticket.links : buildLegacyLinks(ticket);
  if (links.length === 0) return null;

  const invoices = links.filter((link) => link.link_type === 'INVOICE');
  const complianceDocuments = links.filter((link) => link.link_type === 'COMPLIANCE_DOCUMENT');

  return (
    <div className={className}>
      {invoices.length > 0 && (
        <p>
          Linked invoices:{' '}
          {invoices.map((link, index) => (
            <span key={link.ticket_link_id}>
              {index > 0 && ', '}
              {renderLinkLabel(link, getInvoiceHref?.(link) ?? null)}
            </span>
          ))}
        </p>
      )}
      {complianceDocuments.length > 0 && (
        <p>
          Linked compliance documents:{' '}
          {complianceDocuments.map((link, index) => (
            <span key={link.ticket_link_id}>
              {index > 0 && ', '}
              {renderLinkLabel(link, getComplianceDocumentHref?.(link) ?? null)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function buildLegacyLinks(ticket: TicketLinkedItemsProps['ticket']): TicketLinkResponse[] {
  const links: TicketLinkResponse[] = [];
  if (ticket.linked_invoice_id) {
    links.push({
      ticket_link_id: `legacy-invoice-${ticket.linked_invoice_id}`,
      link_type: 'INVOICE',
      entity_id: ticket.linked_invoice_id,
      entity_version_id: null,
      label: ticket.linked_invoice_number ?? ticket.linked_invoice_id,
      version_label: null,
      metadata: {},
      created_at: '',
    });
  }
  if (ticket.linked_compliance_document_id) {
    links.push({
      ticket_link_id: `legacy-compliance-${ticket.linked_compliance_document_id}`,
      link_type: 'COMPLIANCE_DOCUMENT',
      entity_id: ticket.linked_compliance_document_id,
      entity_version_id: null,
      label: ticket.linked_compliance_document_label ?? ticket.linked_compliance_document_id,
      version_label: ticket.linked_compliance_document_version_no
        ? `v${ticket.linked_compliance_document_version_no}`
        : null,
      metadata: {},
      created_at: '',
    });
  }
  return links;
}

function formatLinkLabel(link: TicketLinkResponse) {
  return [link.label ?? link.entity_id, link.version_label].filter(Boolean).join(' ');
}

function renderLinkLabel(link: TicketLinkResponse, href: string | null) {
  const label = formatLinkLabel(link);
  if (!href) return label;
  return (
    <Link
      href={href}
      className="font-medium text-primary underline-offset-4 hover:underline"
    >
      {label}
    </Link>
  );
}

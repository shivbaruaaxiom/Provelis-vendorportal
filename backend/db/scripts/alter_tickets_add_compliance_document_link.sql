ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS linked_compliance_document_id uuid,
    ADD COLUMN IF NOT EXISTS linked_compliance_document_version_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_tickets_linked_compliance_document'
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT fk_tickets_linked_compliance_document
            FOREIGN KEY (linked_compliance_document_id)
            REFERENCES public.vendor_compliance_documents(document_id)
            ON DELETE SET NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_tickets_linked_compliance_document_version'
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT fk_tickets_linked_compliance_document_version
            FOREIGN KEY (linked_compliance_document_version_id)
            REFERENCES public.vendor_compliance_document_versions(version_id)
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tickets_linked_compliance_document
    ON public.tickets (linked_compliance_document_id);

CREATE INDEX IF NOT EXISTS idx_tickets_linked_compliance_document_version
    ON public.tickets (linked_compliance_document_version_id);

ALTER TYPE ticket_category ADD VALUE IF NOT EXISTS 'COMPLIANCE_DOCUMENT_ISSUE';

CREATE TABLE IF NOT EXISTS public.ticket_links (
    ticket_link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id uuid NOT NULL REFERENCES public.tickets(ticket_id) ON DELETE CASCADE,
    vendor_id uuid NOT NULL REFERENCES public.vendors(vendor_id) ON DELETE CASCADE,
    link_type text NOT NULL,
    entity_id uuid NOT NULL,
    entity_version_id uuid NULL,
    label_snapshot text NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by_user_id uuid NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT ticket_links_type_check
        CHECK (link_type IN ('INVOICE', 'COMPLIANCE_DOCUMENT'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_links_unique_entity
    ON public.ticket_links (
        ticket_id,
        link_type,
        entity_id,
        COALESCE(entity_version_id, '00000000-0000-0000-0000-000000000000'::uuid)
    );

CREATE INDEX IF NOT EXISTS idx_ticket_links_ticket
    ON public.ticket_links (ticket_id);

CREATE INDEX IF NOT EXISTS idx_ticket_links_vendor_type_entity
    ON public.ticket_links (vendor_id, link_type, entity_id);

INSERT INTO public.ticket_links (
    ticket_id,
    vendor_id,
    link_type,
    entity_id,
    label_snapshot,
    metadata,
    created_by_user_id,
    created_at
)
SELECT
    t.ticket_id,
    t.vendor_id,
    'INVOICE',
    t.linked_invoice_id,
    vi.vendor_invoice_number,
    jsonb_build_object('status', vi.status::text),
    t.created_by_user_id,
    t.created_at
FROM public.tickets t
LEFT JOIN public.vendor_invoices vi
    ON vi.invoice_id = t.linked_invoice_id
WHERE t.linked_invoice_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.ticket_links (
    ticket_id,
    vendor_id,
    link_type,
    entity_id,
    entity_version_id,
    label_snapshot,
    metadata,
    created_by_user_id,
    created_at
)
SELECT
    t.ticket_id,
    t.vendor_id,
    'COMPLIANCE_DOCUMENT',
    t.linked_compliance_document_id,
    t.linked_compliance_document_version_id,
    vcd.label,
    jsonb_build_object(
        'document_type', vcd.document_type,
        'status', vcd.status::text,
        'version_no', vcdv.version_no,
        'version_status', vcdv.status::text
    ),
    t.created_by_user_id,
    t.created_at
FROM public.tickets t
LEFT JOIN public.vendor_compliance_documents vcd
    ON vcd.document_id = t.linked_compliance_document_id
LEFT JOIN public.vendor_compliance_document_versions vcdv
    ON vcdv.version_id = t.linked_compliance_document_version_id
WHERE t.linked_compliance_document_id IS NOT NULL
ON CONFLICT DO NOTHING;

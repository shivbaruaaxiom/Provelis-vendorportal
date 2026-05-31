CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'compliance_document_status'
    ) THEN
        CREATE TYPE compliance_document_status AS ENUM (
            'MISSING',
            'PENDING_REVIEW',
            'PENDING_REPLACEMENT_REVIEW',
            'APPROVED',
            'REJECTED',
            'EXPIRED'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'compliance_document_version_status'
    ) THEN
        CREATE TYPE compliance_document_version_status AS ENUM (
            'PENDING_REVIEW',
            'APPROVED',
            'REJECTED',
            'SUPERSEDED',
            'EXPIRED'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'compliance_document_event_type'
    ) THEN
        CREATE TYPE compliance_document_event_type AS ENUM (
            'CREATED',
            'UPLOADED',
            'REPLACEMENT_UPLOADED',
            'APPROVED',
            'REJECTED',
            'SUPERSEDED',
            'EXPIRED',
            'METADATA_UPDATED'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_type
        WHERE typname = 'compliance_document_actor_type'
    ) THEN
        CREATE TYPE compliance_document_actor_type AS ENUM (
            'VENDOR',
            'AXIOM',
            'SYSTEM'
        );
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS vendor_compliance_documents (
    document_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    document_type TEXT NOT NULL,
    label TEXT NOT NULL,
    description TEXT NULL,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    is_required BOOLEAN NOT NULL DEFAULT TRUE,

    status compliance_document_status NOT NULL DEFAULT 'MISSING',

    active_version_id UUID NULL,
    pending_version_id UUID NULL,
    expires_at DATE NULL,

    created_by_user_id UUID NULL REFERENCES vendor_users(user_id),
    updated_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_compliance_documents_type_check
        CHECK (length(trim(document_type)) > 0),
    CONSTRAINT vendor_compliance_documents_label_check
        CHECK (length(trim(label)) > 0),
    CONSTRAINT vendor_compliance_documents_distinct_versions_check
        CHECK (
            active_version_id IS NULL
            OR pending_version_id IS NULL
            OR active_version_id <> pending_version_id
        )
);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_documents_vendor_status
    ON vendor_compliance_documents (vendor_id, status);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_documents_vendor_required
    ON vendor_compliance_documents (vendor_id, is_required);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_documents_required_type
    ON vendor_compliance_documents (vendor_id, lower(document_type))
    WHERE is_custom = FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_documents_custom_label
    ON vendor_compliance_documents (vendor_id, lower(document_type), lower(label))
    WHERE is_custom = TRUE;

CREATE TABLE IF NOT EXISTS vendor_compliance_document_versions (
    version_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES vendor_compliance_documents(document_id) ON DELETE CASCADE,
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    version_no INTEGER NOT NULL DEFAULT 1,
    status compliance_document_version_status NOT NULL DEFAULT 'PENDING_REVIEW',

    file_name TEXT NOT NULL,
    content_type TEXT NULL,
    file_size_bytes BIGINT NULL,
    checksum_sha256 TEXT NULL,

    storage_provider TEXT NOT NULL DEFAULT 'AZURE_BLOB',
    bucket_name TEXT NOT NULL DEFAULT 'vendor-compliance-documents',
    storage_path TEXT NOT NULL,
    storage_url TEXT NOT NULL,

    submitted_by_user_id UUID NULL REFERENCES vendor_users(user_id),
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),
    reviewed_at TIMESTAMPTZ NULL,
    review_note TEXT NULL,
    rejection_reason TEXT NULL,
    expires_at DATE NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_compliance_document_versions_file_size_check
        CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
    CONSTRAINT vendor_compliance_document_versions_version_no_check
        CHECK (version_no > 0),
    CONSTRAINT vendor_compliance_document_versions_checksum_sha256_check
        CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[A-Fa-f0-9]{64}$'),
    CONSTRAINT vendor_compliance_document_versions_file_name_check
        CHECK (length(trim(file_name)) > 0)
);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_document_versions_document_status
    ON vendor_compliance_document_versions (document_id, status);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_document_versions_vendor_submitted
    ON vendor_compliance_document_versions (vendor_id, submitted_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_document_versions_storage_path
    ON vendor_compliance_document_versions (bucket_name, storage_path);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_document_versions_version_no
    ON vendor_compliance_document_versions (document_id, version_no);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_document_versions_one_approved
    ON vendor_compliance_document_versions (document_id)
    WHERE status = 'APPROVED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_compliance_document_versions_one_pending
    ON vendor_compliance_document_versions (document_id)
    WHERE status = 'PENDING_REVIEW';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_vendor_compliance_documents_active_version'
    ) THEN
        ALTER TABLE vendor_compliance_documents
            ADD CONSTRAINT fk_vendor_compliance_documents_active_version
            FOREIGN KEY (active_version_id)
            REFERENCES vendor_compliance_document_versions(version_id)
            ON DELETE SET NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_vendor_compliance_documents_pending_version'
    ) THEN
        ALTER TABLE vendor_compliance_documents
            ADD CONSTRAINT fk_vendor_compliance_documents_pending_version
            FOREIGN KEY (pending_version_id)
            REFERENCES vendor_compliance_document_versions(version_id)
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS vendor_compliance_document_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES vendor_compliance_documents(document_id) ON DELETE CASCADE,
    version_id UUID NULL REFERENCES vendor_compliance_document_versions(version_id) ON DELETE SET NULL,
    vendor_id UUID NOT NULL REFERENCES vendors(vendor_id) ON DELETE CASCADE,

    event_type compliance_document_event_type NOT NULL,
    actor_type compliance_document_actor_type NOT NULL,
    actor_vendor_user_id UUID NULL REFERENCES vendor_users(user_id),
    actor_internal_user_id UUID NULL REFERENCES internal_users(internal_user_id),

    previous_status TEXT NULL,
    new_status TEXT NULL,
    note TEXT NULL,
    event_metadata JSONB NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT vendor_compliance_document_events_actor_check
        CHECK (
            (actor_type = 'VENDOR' AND actor_vendor_user_id IS NOT NULL AND actor_internal_user_id IS NULL)
            OR
            (actor_type = 'AXIOM' AND actor_internal_user_id IS NOT NULL AND actor_vendor_user_id IS NULL)
            OR
            (actor_type = 'SYSTEM' AND actor_vendor_user_id IS NULL AND actor_internal_user_id IS NULL)
        )
);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_document_events_document_created
    ON vendor_compliance_document_events (document_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_document_events_vendor_created
    ON vendor_compliance_document_events (vendor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_vendor_compliance_document_events_version
    ON vendor_compliance_document_events (version_id);

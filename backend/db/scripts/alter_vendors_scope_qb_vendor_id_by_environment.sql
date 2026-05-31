ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_t4a_eligible BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS qb_t5018_eligible BOOLEAN NULL;

DROP INDEX IF EXISTS uq_vendors_qb_vendor_id;
DROP INDEX IF EXISTS uq_vendors_qb_environment_qb_vendor_id;

ALTER TABLE vendors
    DROP CONSTRAINT IF EXISTS vendors_qb_vendor_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendors_qb_env_realm_vendor_id
    ON vendors (qb_environment, qb_realm_id, qb_vendor_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND qb_vendor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_vendors_qb_environment
    ON vendors (qb_environment);

CREATE INDEX IF NOT EXISTS ix_vendors_qb_env_realm
    ON vendors (qb_environment, qb_realm_id);

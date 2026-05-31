ALTER TABLE workers
    ADD COLUMN IF NOT EXISTS qb_environment TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_realm_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_fully_qualified_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sub_item BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS qb_parent_item_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_level INTEGER NULL,
    ADD COLUMN IF NOT EXISTS qb_sales_tax_code_ref TEXT NULL,
    ADD COLUMN IF NOT EXISTS qb_sales_tax_included BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS qb_purchase_tax_included BOOLEAN NULL;

DROP INDEX IF EXISTS uq_workers_qb_item_id;
DROP INDEX IF EXISTS uq_workers_external_worker_id;
DROP INDEX IF EXISTS uq_workers_qb_environment_qb_item_id;

ALTER TABLE workers
    DROP CONSTRAINT IF EXISTS workers_qb_item_id_key,
    DROP CONSTRAINT IF EXISTS workers_external_worker_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_workers_qb_env_realm_item_id
    ON workers (qb_environment, qb_realm_id, qb_item_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND qb_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_workers_qb_env_realm
    ON workers (qb_environment, qb_realm_id);

CREATE INDEX IF NOT EXISTS ix_workers_qb_env_realm_external_worker
    ON workers (qb_environment, qb_realm_id, external_worker_id)
    WHERE qb_environment IS NOT NULL
      AND qb_realm_id IS NOT NULL
      AND external_worker_id IS NOT NULL;

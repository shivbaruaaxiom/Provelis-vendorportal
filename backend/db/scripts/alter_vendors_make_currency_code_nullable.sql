ALTER TABLE vendors
    ALTER COLUMN currency_code DROP DEFAULT,
    ALTER COLUMN currency_code DROP NOT NULL;

UPDATE vendors
SET currency_code = NULL
WHERE currency_code = 'USD'
  AND qb_vendor_id IS NOT NULL;

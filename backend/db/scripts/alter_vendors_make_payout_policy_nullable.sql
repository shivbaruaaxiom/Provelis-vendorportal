ALTER TABLE vendors
    ALTER COLUMN payout_policy DROP DEFAULT,
    ALTER COLUMN payout_policy DROP NOT NULL;

UPDATE vendors
SET payout_policy = NULL
WHERE payout_policy = 'ALL_OR_NOTHING'
  AND qb_vendor_id IS NOT NULL;

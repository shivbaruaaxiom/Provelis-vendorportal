ALTER TABLE vendor_terms
    ALTER COLUMN billing_frequency DROP NOT NULL,
    ALTER COLUMN payment_release_basis DROP NOT NULL,
    ALTER COLUMN contingent_on_client_payment DROP NOT NULL,
    ALTER COLUMN payout_policy DROP NOT NULL,
    ALTER COLUMN contingent_on_client_payment DROP DEFAULT,
    ALTER COLUMN payout_policy DROP DEFAULT;

UPDATE vendor_terms
SET
    billing_frequency = NULL,
    payment_release_basis = NULL,
    contingent_on_client_payment = NULL,
    payout_policy = NULL
WHERE source = 'QB_MIRROR';

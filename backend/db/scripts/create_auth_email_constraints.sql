DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM (
            SELECT lower(email) AS normalized_email
            FROM internal_users
            GROUP BY lower(email)
            HAVING COUNT(*) > 1
        ) duplicates
    ) THEN
        RAISE EXCEPTION
            'Cannot create uq_internal_users_email_lower: duplicate case-insensitive emails exist in internal_users.';
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM (
            SELECT lower(email) AS normalized_email
            FROM vendor_users
            GROUP BY lower(email)
            HAVING COUNT(*) > 1
        ) duplicates
    ) THEN
        RAISE EXCEPTION
            'Cannot create uq_vendor_users_email_lower: duplicate case-insensitive emails exist in vendor_users.';
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_internal_users_email_lower
    ON internal_users (lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_users_email_lower
    ON vendor_users (lower(email));

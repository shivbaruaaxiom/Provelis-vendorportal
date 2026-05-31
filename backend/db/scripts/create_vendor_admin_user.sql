-- Create a vendor admin login for an existing vendor.
-- Update the values in the params CTE before running.
WITH params AS (
    SELECT
        '7d87826c-e9d2-4da9-a682-6acdf7afbdea'::uuid AS vendor_id,
        'mike.maner@hickshardware.com'::text AS email,
        'Mike Maner'::text AS full_name,
        '<PASTE_PASSWORD_HASH_HERE>'::text AS password_hash,
        true AS is_active
),
validated_vendor AS (
    SELECT v.vendor_id
    FROM vendors v
    JOIN params p ON p.vendor_id = v.vendor_id
),
inserted_user AS (
    INSERT INTO vendor_users (
        vendor_id,
        email,
        full_name,
        password_hash,
        role,
        is_active,
        created_at,
        updated_at
    )
    SELECT
        p.vendor_id,
        p.email,
        p.full_name,
        p.password_hash,
        'VENDOR_ADMIN'::vendor_user_role,
        p.is_active,
        now(),
        now()
    FROM params p
    JOIN validated_vendor vv ON vv.vendor_id = p.vendor_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM vendor_users vu
        WHERE vu.vendor_id = p.vendor_id
          AND lower(vu.email) = lower(p.email)
    )
    RETURNING user_id, vendor_id, email, role, is_active
)
SELECT *
FROM inserted_user;

-- Optional verification:
-- SELECT user_id, vendor_id, email, full_name, role, is_active, created_at
-- FROM vendor_users
-- WHERE vendor_id = '7d87826c-e9d2-4da9-a682-6acdf7afbdea'::uuid
--   AND lower(email) = lower('mike.maner@hickshardware.com');
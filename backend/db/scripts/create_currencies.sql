CREATE TABLE IF NOT EXISTS currencies (
    currency_code CHAR(3) PRIMARY KEY,
    currency_name TEXT NOT NULL UNIQUE,
    currency_symbol VARCHAR(8) NULL,
    locale_hint VARCHAR(16) NULL,
    description TEXT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO currencies (
    currency_code,
    currency_name,
    currency_symbol,
    locale_hint,
    description,
    is_active
)
VALUES
    ('USD', 'US Dollar', '$', 'en-US', 'United States Dollar', TRUE),
    ('CAD', 'Canadian Dollar', 'C$', 'en-CA', 'Canadian Dollar', TRUE),
    ('INR', 'Indian Rupee', '₹', 'en-IN', 'Indian Rupee', TRUE)
ON CONFLICT (currency_code) DO UPDATE
SET
    currency_name = EXCLUDED.currency_name,
    currency_symbol = EXCLUDED.currency_symbol,
    locale_hint = EXCLUDED.locale_hint,
    description = EXCLUDED.description,
    is_active = EXCLUDED.is_active;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vendors'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE vendors
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END
        WHERE currency_code IS NOT NULL;

        ALTER TABLE vendors
            DROP CONSTRAINT IF EXISTS fk_vendors_currency_code;
        ALTER TABLE vendors
            ADD CONSTRAINT fk_vendors_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vendor_invoices'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE vendor_invoices
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END;

        ALTER TABLE vendor_invoices
            DROP CONSTRAINT IF EXISTS fk_vendor_invoices_currency_code;
        ALTER TABLE vendor_invoices
            ADD CONSTRAINT fk_vendor_invoices_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vendor_terms'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE vendor_terms
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END
        WHERE currency_code IS NOT NULL;

        ALTER TABLE vendor_terms
            DROP CONSTRAINT IF EXISTS fk_vendor_terms_currency_code;
        ALTER TABLE vendor_terms
            ADD CONSTRAINT fk_vendor_terms_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'workers'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE workers
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END;

        ALTER TABLE workers
            DROP CONSTRAINT IF EXISTS fk_workers_currency_code;
        ALTER TABLE workers
            ADD CONSTRAINT fk_workers_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'qb_bills'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE qb_bills
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END;

        ALTER TABLE qb_bills
            DROP CONSTRAINT IF EXISTS fk_qb_bills_currency_code;
        ALTER TABLE qb_bills
            ADD CONSTRAINT fk_qb_bills_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'qb_bill_payments'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE qb_bill_payments
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END;

        ALTER TABLE qb_bill_payments
            DROP CONSTRAINT IF EXISTS fk_qb_bill_payments_currency_code;
        ALTER TABLE qb_bill_payments
            ADD CONSTRAINT fk_qb_bill_payments_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'qb_purchase_orders'
          AND column_name = 'currency_code'
    ) THEN
        UPDATE qb_purchase_orders
        SET currency_code = CASE UPPER(BTRIM(currency_code))
            WHEN 'CAN' THEN 'CAD'
            ELSE UPPER(BTRIM(currency_code))
        END;

        ALTER TABLE qb_purchase_orders
            DROP CONSTRAINT IF EXISTS fk_qb_purchase_orders_currency_code;
        ALTER TABLE qb_purchase_orders
            ADD CONSTRAINT fk_qb_purchase_orders_currency_code
            FOREIGN KEY (currency_code)
            REFERENCES currencies(currency_code);
    END IF;
END $$;

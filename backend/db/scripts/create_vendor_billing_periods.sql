CREATE TABLE IF NOT EXISTS vendor_billing_periods (
    billing_period_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    billing_frequency TEXT NOT NULL
        CHECK (billing_frequency IN ('MONTHLY', 'TWICE_MONTHLY')),
    period_label TEXT NOT NULL,
    period_year INTEGER NOT NULL,
    period_sequence INTEGER NOT NULL,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    scheduled_pay_date DATE NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_vendor_billing_periods_frequency_label
        UNIQUE (billing_frequency, period_label),
    CONSTRAINT uq_vendor_billing_periods_frequency_year_sequence
        UNIQUE (billing_frequency, period_year, period_sequence)
);

CREATE INDEX IF NOT EXISTS ix_vendor_billing_periods_frequency_year_sequence
    ON vendor_billing_periods (billing_frequency, period_year, period_sequence);

INSERT INTO vendor_billing_periods (
    billing_frequency,
    period_label,
    period_year,
    period_sequence,
    period_start,
    period_end,
    scheduled_pay_date
)
VALUES
    ('MONTHLY', 'Jan-26', 2026, 1, DATE '2025-12-29', DATE '2026-02-01', DATE '2026-03-16'),
    ('MONTHLY', 'Feb-26', 2026, 2, DATE '2026-02-02', DATE '2026-03-01', DATE '2026-04-15'),
    ('MONTHLY', 'Mar-26', 2026, 3, DATE '2026-03-02', DATE '2026-03-29', DATE '2026-05-15'),
    ('MONTHLY', 'Apr-26', 2026, 4, DATE '2026-03-30', DATE '2026-05-03', DATE '2026-06-15'),
    ('MONTHLY', 'May-26', 2026, 5, DATE '2026-05-04', DATE '2026-05-31', DATE '2026-07-15'),
    ('MONTHLY', 'Jun-26', 2026, 6, DATE '2026-06-01', DATE '2026-06-28', DATE '2026-08-17'),
    ('MONTHLY', 'Jul-26', 2026, 7, DATE '2026-06-29', DATE '2026-08-02', DATE '2026-09-15'),
    ('MONTHLY', 'Aug-26', 2026, 8, DATE '2026-08-03', DATE '2026-08-30', DATE '2026-10-15'),
    ('MONTHLY', 'Sep-26', 2026, 9, DATE '2026-08-31', DATE '2026-09-27', DATE '2026-11-16'),
    ('MONTHLY', 'Oct-26', 2026, 10, DATE '2026-09-28', DATE '2026-11-01', DATE '2026-12-15'),
    ('MONTHLY', 'Nov-26', 2026, 11, DATE '2026-11-02', DATE '2026-11-29', DATE '2027-01-15'),
    ('MONTHLY', 'Dec-26', 2026, 12, DATE '2026-11-30', DATE '2027-01-03', DATE '2027-02-16')
ON CONFLICT (billing_frequency, period_label) DO UPDATE
SET
    period_year = EXCLUDED.period_year,
    period_sequence = EXCLUDED.period_sequence,
    period_start = EXCLUDED.period_start,
    period_end = EXCLUDED.period_end,
    scheduled_pay_date = EXCLUDED.scheduled_pay_date,
    is_active = TRUE,
    updated_at = now();

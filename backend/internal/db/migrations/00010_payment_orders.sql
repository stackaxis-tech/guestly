-- +goose Up

-- Hotels can pay for their Gustlog plan online (Razorpay; a test gateway in development).
-- A payment order is one attempt to pay. When the gateway confirms it, the money is recorded as a normal
-- client_payments row (mode 'online', reference = the gateway's payment id), with the same receipt numbering
-- and plan extension as a payment an admin records by hand.
ALTER TYPE payment_mode ADD VALUE IF NOT EXISTS 'online';

CREATE TABLE payment_orders (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    property_id          uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    -- 'one_time' today; 'mandate' is reserved for AutoPay (UPI AutoPay / card e-mandate) later.
    kind                 text NOT NULL DEFAULT 'one_time' CHECK (kind IN ('one_time', 'mandate')),
    provider             text NOT NULL,                       -- test | razorpay
    provider_order_id    text NOT NULL DEFAULT '',
    amount               bigint NOT NULL CHECK (amount > 0),  -- paise, set by the server from the plan
    months               int NOT NULL CHECK (months BETWEEN 1 AND 36),
    status               text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'expired')),
    provider_payment_id  text UNIQUE,
    failure_reason       text NOT NULL DEFAULT '',
    client_payment_id    uuid REFERENCES client_payments(id) ON DELETE SET NULL,
    created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at           timestamptz NOT NULL DEFAULT now(),
    paid_at              timestamptz
);
CREATE INDEX payment_orders_property_idx ON payment_orders (property_id, created_at DESC);
CREATE UNIQUE INDEX payment_orders_provider_order_idx ON payment_orders (provider, provider_order_id)
    WHERE provider_order_id <> '';

-- +goose Down

DROP TABLE payment_orders;
-- Postgres can't drop an enum value; 'online' stays on payment_mode, unused.

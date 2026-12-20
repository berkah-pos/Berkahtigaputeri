-- Child 4: Midtrans Snap checkout and short-lived order receipt access.
-- Existing order/payment records are retained; secrets never enter D1.

ALTER TABLE orders ADD COLUMN provider_status TEXT;
ALTER TABLE orders ADD COLUMN provider_transaction_time TEXT;
ALTER TABLE orders ADD COLUMN fee_source TEXT;
ALTER TABLE orders ADD COLUMN refund_amount INTEGER;
ALTER TABLE orders ADD COLUMN snap_token TEXT;
ALTER TABLE orders ADD COLUMN snap_redirect_url TEXT;
ALTER TABLE orders ADD COLUMN snap_state TEXT NOT NULL DEFAULT 'NOT_CREATED'
  CHECK (snap_state IN ('NOT_CREATED','CREATING','READY','CREATE_FAILED','CREATE_UNKNOWN'));
ALTER TABLE orders ADD COLUMN request_idempotency_key_hash TEXT
  CHECK (request_idempotency_key_hash IS NULL OR
    (length(request_idempotency_key_hash)=64 AND request_idempotency_key_hash NOT GLOB '*[^0-9a-f]*'));

CREATE UNIQUE INDEX idx_orders_request_idempotency
  ON orders(request_idempotency_key_hash)
  WHERE request_idempotency_key_hash IS NOT NULL;

CREATE TABLE receipt_tokens (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_receipt_tokens_expiry ON receipt_tokens(expires_at);
CREATE INDEX idx_receipt_tokens_order ON receipt_tokens(order_id);

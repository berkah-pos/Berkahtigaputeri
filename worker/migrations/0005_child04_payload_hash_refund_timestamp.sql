-- Child 04 P0: persist the canonical request-payload digest and confirmed refund timestamp.
-- Additive to the frozen 12-table schema. No new D1 tables are introduced.
ALTER TABLE orders ADD COLUMN order_payload_hash TEXT
  CHECK (order_payload_hash IS NULL OR
    (length(order_payload_hash)=64 AND order_payload_hash NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE orders ADD COLUMN refund_at TEXT;
CREATE INDEX idx_orders_refund_at ON orders(refund_at) WHERE refund_at IS NOT NULL;

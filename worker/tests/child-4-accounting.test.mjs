import test from "node:test";
import assert from "node:assert/strict";
import { serializeAccountingCsv } from "../src/admin.ts";

test("monthly accounting CSV exports order snapshots, fees, settlement and refund timestamps", () => {
  const csv = serializeAccountingCsv([{
    order_id: "order-123",
    term: "MONTHLY",
    payment_state: "REFUNDED",
    provider_status: "refund",
    gross_idr: 123456,
    fee_idr: 2500,
    net_idr: 120956,
    payment_method: "qris,static",
    transaction_id: "midtrans-tx-123",
    settlement_at_utc: "2026-12-01T02:00:00.000Z",
    settlement_date_utc: "2026-12-01",
    refund_at_utc: "2026-12-03T09:30:00.000Z",
    refund_amount_idr: 123456,
    customer_email: "admin@berkahtigaputeri.co.id"
  }]);
  assert.match(csv, /^order_id,term,payment_state,provider_status,gross_idr,fee_idr,net_idr,/);
  assert.match(csv, /order-123,MONTHLY,REFUNDED,refund,123456,2500,120956/);
  assert.match(csv, /"qris,static"/);
  assert.match(csv, /midtrans-tx-123/);
  assert.match(csv, /2026-12-01T02:00:00.000Z/);
  assert.match(csv, /2026-12-03T09:30:00.000Z/);
  assert.match(csv, /123456,a\*\*\*@berkahtigaputeri\.co\.id/);
  assert.ok(csv.endsWith("\r\n"));
});

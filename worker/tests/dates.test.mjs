import test from "node:test";
import assert from "node:assert/strict";
import { addUtcDays, calculateNewExpiry, entitlementStatus } from "../src/dates.ts";

test("fixed 30 and 365 UTC-day renewal vectors",()=>{
 assert.equal(addUtcDays("2026-12-20",30),"2027-01-19");
 assert.equal(addUtcDays("2026-12-20",365),"2027-12-20");
 assert.deepEqual(calculateNewExpiry("2026-12-20",30,"2026-12-24",null),{issued:"2026-12-20",exp:"2027-01-23"});
 assert.deepEqual(calculateNewExpiry("2026-12-25",30,"2026-12-24",null),{issued:"2026-12-25",exp:"2027-01-24"});
 assert.deepEqual(calculateNewExpiry("2027-01-10",30,null,"2027-01-30"),{issued:"2027-01-10",exp:"2027-03-01"});
 assert.equal(calculateNewExpiry("2026-12-20",365,"2026-12-24",null).exp,"2027-12-24");
 assert.equal(calculateNewExpiry("2027-01-10",365,null,"2027-01-30").exp,"2028-01-30");
});

test("exclusive expiry and informational three-day grace",()=>{
 assert.equal(entitlementStatus("2026-12-24","2026-12-23"),"ACTIVE");
 assert.equal(entitlementStatus("2026-12-24","2026-12-24"),"EXPIRED_GRACE");
 assert.equal(entitlementStatus("2026-12-24","2026-12-26"),"EXPIRED_GRACE");
 assert.equal(entitlementStatus("2026-12-24","2026-12-27"),"EXPIRED");
});

test("leap-day date arithmetic remains UTC calendar based",()=>{
 assert.equal(addUtcDays("2028-02-28",1),"2028-02-29");
 assert.equal(addUtcDays("2028-02-28",365),"2029-02-27");
 assert.throws(()=>addUtcDays("2027-02-29",1),/INVALID_DATE/);
});

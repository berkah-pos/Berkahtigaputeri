import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {DEFAULT_PUBLIC_LICENSE_CONFIG,buildOrderStatusRequest,calculateAnnualSavings,canSubmitPurchase,clearCheckoutAttempt,formatRupiah,getOrCreateCheckoutIdempotency,isApprovedMidtransRedirect,isValidHwid,isValidReceiptToken,normalizeEmailInput,normalizeHwidInput,parsePurchasePrefill,resolveOrderRestoreId,resolvePublicLicenseConfig,validateProductionVersionManifest,validateVersionEndpointParity} from "../../src/scripts/sales-pages.js";
const validConfig={ok:true,data:{config_source:"D1",trial_days:7,monthly_days:30,annual_days:365,price_monthly:99900,price_annual:999000}};
test("pricing uses validated D1 configuration",()=>{const r=resolvePublicLicenseConfig(validConfig);assert.equal(r.source,"SERVER");assert.equal(r.estimated,false);assert.equal(r.config.price_annual,999000);});
test("pricing labels fallback values as estimates",()=>{const r=resolvePublicLicenseConfig(null);assert.equal(r.source,"FALLBACK");assert.equal(r.estimated,true);assert.deepEqual(r.config,DEFAULT_PUBLIC_LICENSE_CONFIG);});
test("invalid values and default fallback are not treated as server-authoritative",()=>{assert.equal(resolvePublicLicenseConfig({ok:true,data:{...validConfig.data,price_monthly:0}}).estimated,true);assert.equal(resolvePublicLicenseConfig({ok:true,data:{...validConfig.data,config_source:"DEFAULT_FALLBACK"}}).estimated,true);});
test("Rupiah values are formatted safely",()=>{assert.match(formatRupiah(99900),/99\.900/);assert.equal(formatRupiah(-1),"—");});
test("annual savings compare annual amount with twelve monthly payments",()=>{assert.equal(calculateAnnualSavings(99900,999000),199800);assert.equal(calculateAnnualSavings(10,120),0);});
test("email and HWID input are normalized",()=>{assert.equal(normalizeEmailInput(" owner@example.com "),"owner@example.com");assert.equal(normalizeHwidInput(" ABCDEF "),"abcdef");});
test("HWID requires exactly 64 lowercase hexadecimal characters",()=>{assert.equal(isValidHwid("a".repeat(64)),true);assert.equal(isValidHwid("g".repeat(64)),false);assert.equal(isValidHwid("a".repeat(63)),false);});
test("purchase prefill only accepts TRIAL MONTHLY and ANNUAL",()=>{assert.deepEqual(parsePurchasePrefill("?email=a%2Bb%40example.com&hwid=ABC&term=ANNUAL"),{email:"a+b@example.com",hwid:"abc",term:"ANNUAL",hasPrefill:true});assert.equal(parsePurchasePrefill("?term=bad").term,"TRIAL");assert.equal(parsePurchasePrefill("").hasPrefill,false);});
test("Production manifest only permits a trusted APK URL and required metadata",()=>{const m={versionCode:2,versionName:"1.2.0",apkUrl:"https://berkahtigaputeri.co.id/download/berkah-pos.apk",sha256:"a".repeat(64),releaseNotes:"Perbaikan."};assert.equal(validateProductionVersionManifest(m),true);assert.equal(validateProductionVersionManifest({...m,versionName:"1.2.0-qa"}),false);assert.equal(validateProductionVersionManifest({...m,apkUrl:"http://berkahtigaputeri.co.id/a.apk"}),false);assert.equal(validateProductionVersionManifest({...m,apkUrl:"https://elsewhere.example/a.apk"}),false);});
test("Midtrans redirects only accept approved HTTPS Snap domains",()=>{assert.equal(isApprovedMidtransRedirect("https://app.sandbox.midtrans.com/snap/v2/vtweb/id"),true);assert.equal(isApprovedMidtransRedirect("https://app.midtrans.com/snap/v2/vtweb/id"),true);assert.equal(isApprovedMidtransRedirect("https://evil.example/snap/v2/vtweb/id"),false);assert.equal(isApprovedMidtransRedirect("http://app.midtrans.com/snap/v2/vtweb/id"),false);});
test("receipt secret is only sent as X-Receipt-Token header",()=>{const token="A".repeat(43),r=buildOrderStatusRequest("order_12345678",token);assert.equal(isValidReceiptToken(token),true);assert.equal(r.headers["X-Receipt-Token"],token);assert.equal(r.body,JSON.stringify({order_id:"order_12345678"}));assert.equal(r.body.includes(token),false);assert.throws(()=>buildOrderStatusRequest("order_12345678","bad"),TypeError);});

test("email normalization matches Worker ASCII trim, NFC and lowercase while preserving plus tags",()=>{
  assert.equal(normalizeEmailInput(" \tOWNER+tag@EXAMPLE.COM\r\n"),"owner+tag@example.com");
  assert.equal(normalizeEmailInput("e\u0301@example.com"),"é@example.com");
  assert.equal(normalizeEmailInput("\u00a0owner@example.com\u00a0"),"\u00a0owner@example.com\u00a0");
});
test("version endpoints require identical body, content-type, cache-control, versionCode and sha256",()=>{
  const body=JSON.stringify({versionCode:4,versionName:"1.4.0",apkUrl:"https://berkahtigaputeri.co.id/download/berkah-pos.apk",sha256:"b".repeat(64),releaseNotes:"Perbaikan."});
  const sameA=new Response(body,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=300"}});
  const sameB=new Response(body,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=300"}});
  assert.equal(validateVersionEndpointParity(sameA,sameB,body,body),true);
  const wrongCache=new Response(body,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
  assert.equal(validateVersionEndpointParity(sameA,wrongCache,body,body),false);
  assert.equal(validateVersionEndpointParity(sameA,sameB,body,body+" "),false);
  assert.equal(validateVersionEndpointParity(new Response(body,{status:503}),sameB,body,body),false);
});
test("new checkout clears prior order, receipt, and idempotency state without affecting unrelated session data",()=>{
  const values=new Map([
    ["berkah-pos:last-order-id","order_12345678"],
    ["berkah-pos:show-order","1"],
    ["berkah-pos:checkout-idempotency","BP-old-key"],
    ["berkah-pos:checkout-fingerprint","old-fingerprint"],
    ["berkah-pos:receipt:order_12345678","A".repeat(43)],
    ["theme","dark"]
  ]);
  const storage={
    get length(){return values.size;},
    key(index){return [...values.keys()][index]??null;},
    removeItem(key){values.delete(key);}
  };
  assert.equal(clearCheckoutAttempt(storage),true);
  assert.equal(values.has("berkah-pos:last-order-id"),false);
  assert.equal(values.has("berkah-pos:show-order"),false);
  assert.equal(values.has("berkah-pos:checkout-idempotency"),false);
  assert.equal(values.has("berkah-pos:checkout-fingerprint"),false);
  assert.equal(values.has("berkah-pos:receipt:order_12345678"),false);
  assert.equal(values.get("theme"),"dark");
});

test("checkout stays blocked without a verified 64-hex HWID and enables only a complete valid form",()=>{
  const base={storageAvailable:true,emailValid:true,email:"owner@example.com",consent:true};
  assert.equal(canSubmitPurchase({...base,hwid:""}),false);
  assert.equal(canSubmitPurchase({...base,hwid:"HWID_UNAVAILABLE"}),false);
  assert.equal(canSubmitPurchase({...base,hwid:"a".repeat(63)}),false);
  assert.equal(canSubmitPurchase({...base,hwid:"a".repeat(64)}),true);
  assert.equal(canSubmitPurchase({...base,hwid:"a".repeat(64),storageAvailable:false}),false);
  assert.equal(canSubmitPurchase({...base,hwid:"a".repeat(64),consent:false}),false);
});
test("same checkout identity reuses one idempotency key after a network retry; changed identity gets a new key",async()=>{
  const values=new Map();
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  const first=await getOrCreateCheckoutIdempotency("owner@example.com\u0000"+"a".repeat(64)+"\u0000MONTHLY",storage);
  const retry=await getOrCreateCheckoutIdempotency("owner@example.com\u0000"+"a".repeat(64)+"\u0000MONTHLY",storage);
  assert.equal(retry,first);
  const changed=await getOrCreateCheckoutIdempotency("owner@example.com\u0000"+"a".repeat(64)+"\u0000ANNUAL",storage);
  assert.notEqual(changed,first);
  assert.match(changed,/^BP-[0-9a-f]{32}$/);
});
test("successful order panel restores after refresh from same-tab session state, not from receipt URL",()=>{
  const values=new Map([
    ["berkah-pos:last-order-id","order_12345678"],
    ["berkah-pos:show-order","1"]
  ]);
  const storage={getItem:key=>values.get(key)??null};
  assert.equal(resolveOrderRestoreId("",storage,false),"order_12345678");
  assert.equal(resolveOrderRestoreId("?order_id=order_87654321",storage,false),"order_87654321");
  assert.equal(resolveOrderRestoreId("?email=owner%40example.com&term=MONTHLY",storage,true),null);
  assert.equal(resolveOrderRestoreId("?order_id=bad&email=owner%40example.com",storage,true),null);
});


test("direct APK installation guidance stops on Android security or developer-verification warnings", async () => {
  const page = await readFile(new URL("../../src/pages/harga.astro", import.meta.url), "utf8");
  assert.match(page, /Jika Android menampilkan peringatan keamanan atau identitas pengembang belum terverifikasi, batalkan pemasangan dan hubungi dukungan resmi\./);
  assert.match(page, /Jangan menonaktifkan Play Protect, mengabaikan peringatan, atau menggunakan langkah bypass verifikasi\./);
});

test("privacy page discloses the third-party QR image request and metadata processing", async () => {
  const page = await readFile(new URL("../../src/pages/kebijakan-privasi.astro", import.meta.url), "utf8");
  assert.ok(page.includes("api.qrserver.com"));
  assert.ok(page.includes("parameter <code>data</code>"));
  assert.ok(page.includes("alamat IP/host, referer"));
  assert.ok(page.includes("goqr.me/privacy-safety-security"));
  assert.ok(page.includes("Pengunjung tetap dapat menggunakan tombol unduh resmi tanpa memindai kode QR"));
});

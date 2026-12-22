import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash, verify as verifyNode } from "node:crypto";
import { activeLicenseKeyVersion, signLicense, base64ToBytes } from "../src/crypto.ts";

test("Ed25519 output matches Android SPKI verification and exact seven-field bytes",async()=>{
 const pair=generateKeyPairSync("ed25519");
 const privateDer=pair.privateKey.export({format:"der",type:"pkcs8"});
 const publicDer=pair.publicKey.export({format:"der",type:"spki"});
 const env={
  LICENSE_PRIVATE_KEY_PKCS8_BASE64:Buffer.from(privateDer).toString("base64"),
  LICENSE_PUBLIC_KEY_SPKI_BASE64:Buffer.from(publicDer).toString("base64")
 };
 const result=await signLicense(env,{
  v:1,email:"buyer+shop@example.com",hwid:"a".repeat(64),
  plan:"TRIAL",modules:["COMPLETE"],issued:"2026-12-17",exp:"2026-12-24"
 },createHash("sha256").update(publicDer).digest("hex"));
 const parts=result.file.split(".");
 assert.equal(parts.length,2);
 assert.equal(parts[0],Buffer.from(result.canonical,"utf8").toString("base64url"));
 assert.deepEqual(Object.keys(JSON.parse(result.canonical)),["v","email","hwid","plan","modules","exp","issued"]);
 const signature=Buffer.from(parts[1].replace(/-/g,"+").replace(/_/g,"/"),"base64");
 assert.equal(signature.length,64);
 assert.equal(verifyNode(null,Buffer.from(result.canonical),pair.publicKey,signature),true);
 assert.equal(result.canonical.includes("buyer+shop@example.com"),true);
});

test("signer refuses a private key that does not match the configured Android public key",async()=>{
 const a=generateKeyPairSync("ed25519"), b=generateKeyPairSync("ed25519");
 const env={
  LICENSE_PRIVATE_KEY_PKCS8_BASE64:a.privateKey.export({format:"der",type:"pkcs8"}).toString("base64"),
  LICENSE_PUBLIC_KEY_SPKI_BASE64:b.publicKey.export({format:"der",type:"spki"}).toString("base64")
 };
 await assert.rejects(()=>signLicense(env,{
  v:1,email:"buyer@example.com",hwid:"b".repeat(64),
  plan:"TRIAL",modules:["COMPLETE"],issued:"2026-12-17",exp:"2026-12-24"
 },createHash("sha256").update(b.publicKey.export({format:"der",type:"spki"})).digest("hex")),/SIGNING_KEY_MISMATCH/);
});


test("Production v2 activation and signing require the Android public-key SHA-256 fingerprint",async()=>{
 const pair=generateKeyPairSync("ed25519");
 const privateDer=pair.privateKey.export({format:"der",type:"pkcs8"});
 const publicDer=pair.publicKey.export({format:"der",type:"spki"});
 const fingerprint=createHash("sha256").update(publicDer).digest("hex");
 const baseEnv={
  LICENSE_ACTIVE_KEY_VERSION:"2",
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2:privateDer.toString("base64"),
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2:publicDer.toString("base64")
 };
 assert.throws(()=>activeLicenseKeyVersion(baseEnv),/PUBLIC_KEY_FINGERPRINT_UNAVAILABLE/);
 await assert.rejects(()=>signLicense(baseEnv,{
  v:2,email:"buyer@example.com",hwid:"c".repeat(64),
  plan:"MONTHLY",modules:["COMPLETE"],issued:"2026-12-17",exp:"2027-01-16"
 },fingerprint),/PUBLIC_KEY_FINGERPRINT_UNAVAILABLE/);

 const env={...baseEnv,LICENSE_PUBLIC_KEY_SHA256_V2:fingerprint};
 assert.equal(activeLicenseKeyVersion(env),2);
 const signed=await signLicense(env,{
  v:2,email:"buyer@example.com",hwid:"c".repeat(64),
  plan:"MONTHLY",modules:["COMPLETE"],issued:"2026-12-17",exp:"2027-01-16"
 });
 const parts=signed.file.split(".");
 const signature=Buffer.from(parts[1].replace(/-/g,"+").replace(/_/g,"/"),"base64");
 assert.equal(verifyNode(null,Buffer.from(signed.canonical),pair.publicKey,signature),true);
});

test("Production v2 signer rejects a public-key fingerprint that differs from the configured Android fingerprint",async()=>{
 const pair=generateKeyPairSync("ed25519");
 const privateDer=pair.privateKey.export({format:"der",type:"pkcs8"});
 const publicDer=pair.publicKey.export({format:"der",type:"spki"});
 const env={
  LICENSE_ACTIVE_KEY_VERSION:"2",
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2:privateDer.toString("base64"),
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2:publicDer.toString("base64"),
  LICENSE_PUBLIC_KEY_SHA256_V2:"0".repeat(64)
 };
 await assert.rejects(()=>signLicense(env,{
  v:2,email:"buyer@example.com",hwid:"d".repeat(64),
  plan:"ANNUAL",modules:["COMPLETE"],issued:"2026-12-17",exp:"2027-12-17"
 }),/PUBLIC_KEY_FINGERPRINT_MISMATCH/);
});

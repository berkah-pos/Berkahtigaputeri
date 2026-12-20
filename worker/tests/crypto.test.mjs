import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash, verify as verifyNode } from "node:crypto";
import { signLicense, base64ToBytes } from "../src/crypto.ts";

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
 assert.match(parts[0],/^[A-Za-z0-9_-]+$/);
 assert.match(parts[1],/^[A-Za-z0-9_-]{86}$/);
 assert.deepEqual(Object.keys(JSON.parse(result.canonical)),["v","email","hwid","plan","modules","exp","issued"]);
 const signature=Buffer.from(parts[1],"base64url");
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
  plan:"MONTHLY",modules:["COMPLETE"],issued:"2026-12-17",exp:"2026-12-24"
 },createHash("sha256").update(b.publicKey.export({format:"der",type:"spki"})).digest("hex")),/SIGNING_KEY_MISMATCH/);
});

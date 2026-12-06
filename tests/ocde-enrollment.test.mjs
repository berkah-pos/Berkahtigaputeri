import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { onRequest } from "../functions/api/ocde/[[path]].ts";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const ORIGIN = "https://berkahtigaputeri.co.id";
const toBase64Url = (bytes) => Buffer.from(bytes).toString("base64url");
const fromBase64Url = (value) => new Uint8Array(Buffer.from(value, "base64url"));
const sha256Url = async (value) => toBase64Url(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

function rawEcdsaToDer(raw) {
  const integer = (part) => {
    let value = Buffer.from(part);
    while (value.length > 1 && value[0] === 0) value = value.subarray(1);
    if (value[0] & 0x80) value = Buffer.concat([Buffer.from([0]), value]);
    return Buffer.concat([Buffer.from([0x02, value.length]), value]);
  };
  const r = integer(raw.subarray(0, 32));
  const s = integer(raw.subarray(32, 64));
  const body = Buffer.concat([r, s]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

class Statement {
  constructor(db, sql) { this.db=db; this.sql=sql; this.values=[]; }
  bind(...values) { this.values=values; return this; }
  first() { return this.db.first(this.sql,this.values); }
  all() { return this.db.all(this.sql,this.values); }
  run() { return this.db.run(this.sql,this.values); }
}

class EnrollmentD1 {
  constructor({ expired = false } = {}) {
    const now=Date.now();
    this.invite={
      token_hash:"", merchant_id:"merchant-a", store_id:"store-a",
      intended_role:"POS_REPLICA", display_label:"Terminal Kasir B",
      expires_at_epoch_ms: expired ? now-1000 : now+600000,
      status:"ISSUED", claim_id:null, claimed_by_device_id:null
    };
    this.challenges=new Map();
    this.claimChallenges=new Map();
    this.devices=new Map();
    this.writes=[];
  }
  prepare(sql){return new Statement(this,sql);}
  async first(sql,values){
    const q=sql.replace(/\s+/g," ").trim();
    if(q.includes("FROM ocde_enrollment_invites WHERE token_hash = ?")){
      return values[0]===this.invite.token_hash ? {...this.invite} : null;
    }
    if(q.includes("FROM ocde_enrollment_claim_challenges c") && q.includes("JOIN ocde_enrollment_invites i")){
      const challenge=this.claimChallenges.get(values[0]);
      if(!challenge || challenge.device_id!==values[1])return null;
      return {...challenge,
        invitation_token_hash:this.invite.token_hash,
        merchant_id:this.invite.merchant_id,store_id:this.invite.store_id,
        intended_role:this.invite.intended_role,display_label:this.invite.display_label,
        invitation_expires_at_epoch_ms:this.invite.expires_at_epoch_ms,
        invitation_status:this.invite.status};
    }
    if(q.includes("FROM ocde_devices WHERE id = ? AND installation_id = ?")){
      const d=this.devices.get(values[0]);
      return d&&d.installation_id===values[1]?{id:d.id,installation_id:d.installation_id}:null;
    }
    if(q.includes("FROM ocde_device_challenges c JOIN ocde_devices d")){
      const ch=this.challenges.get(values[0]);const d=this.devices.get(values[1]);
      return ch&&d&&ch.device_id===d.id?{...ch,...d,device_installation_id:d.installation_id}:null;
    }
    return null;
  }
  async all(){return {results:[]};}
  async run(sql,values){
    const q=sql.replace(/\s+/g," ").trim();
    this.writes.push({query:q,values});
    if(q.startsWith("INSERT INTO ocde_enrollment_claim_challenges")){
      const [id,deviceId,nonceHash,created,expires,tokenHash,installationId,fingerprint,spki]=values;
      const row={id,device_id:deviceId,nonce_hash:nonceHash,created_at_epoch_ms:created,
        expires_at_epoch_ms:expires,consumed_at_epoch_ms:null,
        invitation_token_hash:tokenHash,installation_id:installationId,
        public_key_fingerprint_sha256:fingerprint,public_key_spki_b64:spki};
      this.claimChallenges.set(id,row);return {success:true,meta:{changes:1}};
    }
    if(q.startsWith("INSERT INTO ocde_device_challenges")){
      const [id,deviceId,nonceHash,created,expires,...rest]=values;
      const purpose=q.includes("'ENROLLMENT_STATUS'")?"ENROLLMENT_STATUS":"CREDENTIAL";
      const row={id,device_id:deviceId,nonce_hash:nonceHash,created_at_epoch_ms:created,
        expires_at_epoch_ms:expires,consumed_at_epoch_ms:null,purpose};
      if(rest.length){row.installation_id=rest[0];}
      this.challenges.set(id,row);return {success:true,meta:{changes:1}};
    }
    if(q.startsWith("UPDATE ocde_enrollment_invites SET status = 'EXPIRED'")){
      if(this.invite.status==="ISSUED"&&this.invite.expires_at_epoch_ms<=values[1]){
        this.invite.status="EXPIRED";return {success:true,meta:{changes:1}};
      }
      return {success:true,meta:{changes:0}};
    }
    if(q.startsWith("UPDATE ocde_enrollment_invites SET status = 'CLAIMED'")){
      const [claimedAt,consumedAt,claimId,deviceId,tokenHash,now]=values;
      if(this.invite.token_hash===tokenHash&&this.invite.status==="ISSUED"&&this.invite.expires_at_epoch_ms>now){
        this.invite.status="CLAIMED";this.invite.claimed_at_epoch_ms=claimedAt;
        this.invite.consumed_at_epoch_ms=consumedAt;this.invite.claim_id=claimId;
        this.invite.claimed_by_device_id=deviceId;return {success:true,meta:{changes:1}};
      }
      return {success:true,meta:{changes:0}};
    }
    if(q.startsWith("INSERT INTO ocde_devices")){
      const [id,installationId,spki,fingerprint,claimedAt,created,updated,tokenHash,claimId,deviceId]=values;
      if(this.invite.token_hash===tokenHash&&this.invite.status==="CLAIMED"&&
        this.invite.claim_id===claimId&&this.invite.claimed_by_device_id===deviceId&&!this.devices.has(id)){
        this.devices.set(id,{id,merchant_id:this.invite.merchant_id,store_id:this.invite.store_id,
          installation_id:installationId,display_label:this.invite.display_label,device_role:this.invite.intended_role,
          status:"PENDING_APPROVAL",public_key_spki_b64:spki,public_key_fingerprint_sha256:fingerprint,
          authority_epoch:0,claimed_at_epoch_ms:claimedAt,created_at_epoch_ms:created,updated_at_epoch_ms:updated});
        return {success:true,meta:{changes:1}};
      }
      return {success:true,meta:{changes:0}};
    }
    if(q.startsWith("UPDATE ocde_enrollment_claim_challenges SET consumed_at_epoch_ms")){
      const [now,id,deviceId,expiry]=values;const ch=this.claimChallenges.get(id);
      if(ch&&ch.device_id===deviceId&&ch.consumed_at_epoch_ms===null&&ch.expires_at_epoch_ms>expiry){
        ch.consumed_at_epoch_ms=now;return {success:true,meta:{changes:1}};
      }
      return {success:true,meta:{changes:0}};
    }
    if(q.startsWith("UPDATE ocde_device_challenges SET consumed_at_epoch_ms")){
      const [now,id,deviceId,expiry]=values;const ch=this.challenges.get(id);
      if(ch&&ch.device_id===deviceId&&ch.consumed_at_epoch_ms===null&&ch.expires_at_epoch_ms>expiry){
        ch.consumed_at_epoch_ms=now;return {success:true,meta:{changes:1}};
      }
      return {success:true,meta:{changes:0}};
    }
    return {success:true,meta:{changes:1}};
  }
  async batch(statements){
    const results=[];
    for(const s of statements)results.push(await s.run());
    return results;
  }
}

function makeRequest(path,body){
  return new Request(`${ORIGIN}/api/ocde/${path}`,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
  });
}
async function invoke(env,path,body){
  const response=await onRequest({request:makeRequest(path,body),env});
  return {response,payload:await response.json()};
}
async function createIdentity(){
  const pair=await webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki=toBase64Url(await webcrypto.subtle.exportKey("spki",pair.publicKey));
  const token=toBase64Url(webcrypto.getRandomValues(new Uint8Array(32)));
  return {pair,spki,token,deviceId:"device-install-0001",installationId:"install-00000001"};
}
async function sign(pair,message){
  const raw=new Uint8Array(await webcrypto.subtle.sign(
    {name:"ECDSA",hash:"SHA-256"},pair.privateKey,new TextEncoder().encode(message)
  ));
  return toBase64Url(rawEcdsaToDer(raw));
}
async function beginClaim(env,db,identity){
  const tokenHash=await sha256Url(identity.token);db.invite.token_hash=tokenHash;
  const {response,payload}=await invoke(env,"device/enrollment/challenge",{
    invitationToken:identity.token,deviceId:identity.deviceId,installationId:identity.installationId,
    publicKeySpkiBase64Url:identity.spki
  });
  return {response,payload,tokenHash};
}

test("claim binds the invitation to the generated public key and server nonce, not caller merchant/store IDs",async()=>{
  const DB=new EnrollmentD1();const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  assert.equal(begun.response.status,200);
  const message=`BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${identity.deviceId}|${identity.installationId}|${begun.payload.challengeId}|${begun.payload.nonce}|${begun.tokenHash}`;
  const signature=await sign(identity.pair,message);
  const claimed=await invoke(env,"device/claim",{
    deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,
    signatureDerBase64Url:signature,merchantId:"merchant-b",storeId:"store-b"
  });
  assert.equal(claimed.response.status,201);
  assert.equal(claimed.payload.status,"PENDING_APPROVAL");
  assert.equal(DB.devices.get(identity.deviceId).merchant_id,"merchant-a");
  assert.equal(DB.devices.get(identity.deviceId).store_id,"store-a");
  assert.equal(DB.devices.get(identity.deviceId).installation_id,identity.installationId);
});

test("invalid proof-of-possession cannot consume an invitation",async()=>{
  const DB=new EnrollmentD1();const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  const forged=await invoke(env,"device/claim",{
    deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,
    signatureDerBase64Url:toBase64Url(new Uint8Array(72).fill(7))
  });
  assert.equal(forged.response.status,403);
  assert.equal(DB.invite.status,"ISSUED");
  const valid=await sign(identity.pair,`BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${identity.deviceId}|${identity.installationId}|${begun.payload.challengeId}|${begun.payload.nonce}|${begun.tokenHash}`);
  const claimed=await invoke(env,"device/claim",{
    deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,
    signatureDerBase64Url:valid
  });
  assert.equal(claimed.response.status,201);
});

test("an invitation cannot be replayed after the first claim",async()=>{
  const DB=new EnrollmentD1();const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  const msg=`BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${identity.deviceId}|${identity.installationId}|${begun.payload.challengeId}|${begun.payload.nonce}|${begun.tokenHash}`;
  const signature=await sign(identity.pair,msg);
  const body={deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,signatureDerBase64Url:signature};
  assert.equal((await invoke(env,"device/claim",body)).response.status,201);
  assert.equal((await invoke(env,"device/claim",body)).response.status,409);
  assert.equal((await invoke(env,"device/enrollment/challenge",{
    invitationToken:identity.token,deviceId:"device-install-0002",installationId:"install-00000002",
    publicKeySpkiBase64Url:identity.spki
  })).response.status,410);
  assert.equal(DB.devices.size,1);
});

test("expired invitation is rejected with an explicit expired state",async()=>{
  const DB=new EnrollmentD1({expired:true});const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  assert.equal(begun.response.status,410);
  assert.equal(begun.payload.status,"EXPIRED");
  assert.equal(DB.invite.status,"EXPIRED");
});

test("status polling requires a fresh nonce signed by the enrolled installation key",async()=>{
  const DB=new EnrollmentD1();const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  const claimMessage=`BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${identity.deviceId}|${identity.installationId}|${begun.payload.challengeId}|${begun.payload.nonce}|${begun.tokenHash}`;
  const claimSignature=await sign(identity.pair,claimMessage);
  await invoke(env,"device/claim",{
    deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,
    signatureDerBase64Url:claimSignature
  });
  const statusChallenge=await invoke(env,"device/enrollment/status-challenge",{
    deviceId:identity.deviceId,installationId:identity.installationId
  });
  assert.equal(statusChallenge.response.status,200);
  const statusMessage=`BERKAH-POS-OCDE-ENROLLMENT-STATUS-V1|${identity.deviceId}|${identity.installationId}|${statusChallenge.payload.challengeId}|${statusChallenge.payload.nonce}`;
  const statusSignature=await sign(identity.pair,statusMessage);
  const status=await invoke(env,"device/enrollment/status",{
    deviceId:identity.deviceId,installationId:identity.installationId,
    challengeId:statusChallenge.payload.challengeId,nonce:statusChallenge.payload.nonce,
    signatureDerBase64Url:statusSignature
  });
  assert.equal(status.response.status,200);
  assert.equal(status.payload.status,"PENDING_APPROVAL");
  assert.equal((await invoke(env,"device/enrollment/status",{
    deviceId:identity.deviceId,installationId:identity.installationId,
    challengeId:statusChallenge.payload.challengeId,nonce:statusChallenge.payload.nonce,
    signatureDerBase64Url:statusSignature
  })).response.status,403);
});

test("a pending device cannot request an active credential before Owner approval",async()=>{
  const DB=new EnrollmentD1();const env={DB};const identity=await createIdentity();
  const begun=await beginClaim(env,DB,identity);
  const message=`BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${identity.deviceId}|${identity.installationId}|${begun.payload.challengeId}|${begun.payload.nonce}|${begun.tokenHash}`;
  const signature=await sign(identity.pair,message);
  await invoke(env,"device/claim",{
    deviceId:identity.deviceId,challengeId:begun.payload.challengeId,nonce:begun.payload.nonce,
    signatureDerBase64Url:signature
  });
  const denied=await invoke(env,"device/challenge",{
    deviceId:identity.deviceId,installationId:identity.installationId
  });
  assert.equal(denied.response.status,403);
});

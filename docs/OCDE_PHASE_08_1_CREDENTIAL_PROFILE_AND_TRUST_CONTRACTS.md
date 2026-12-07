# BERKAH POS OCDE — Phase 08.1 Credential Profile and Trust Contracts

**Scope:** Phase 08.1 only. This document defines the shared device-credential profile and trust boundary. It does not implement credential refresh/rotation routes, Owner suspension/revocation workflows, LAN revocation distribution, TLS transport, or durable command replay.

## 1. Repository boundary and selected format

The Android client verifies an issuer-signed compact JOSE JWS using **ES256** (ECDSA over NIST P-256 with SHA-256). The website control plane signs credentials inside a Cloudflare Pages Function using Web Crypto. The credential is an application-layer authorization object; it is **not** an X.509 certificate, does not occupy a TLS certificate slot, and does not independently establish mTLS.

The compact JWS is three segments: protected header, payload and 64-byte P1363 signature. Header and payload are UTF-8 JSON, base64url encoded without padding. The JWS signature covers the exact ASCII bytes represented by BASE64URL(header) + "." + BASE64URL(payload). A verifier MUST verify those original encoded bytes and MUST NOT parse and reserialize the JSON before signature verification.

Profile serialization uses fixed property insertion order, compact JSON without insignificant whitespace, UTF-8, integer NumericDate seconds, and unpadded base64url. This yields deterministic issuer output. JWS verification is over the transmitted bytes; JSON canonicalization is not a substitute for signature verification.

## 2. Protected header

The protected header has exactly these required members:

| Member | Type | Rule |
|---|---|---|
| alg | string | Exactly ES256; algorithm negotiation is forbidden |
| typ | string | Exactly JWT for device credentials |
| kid | string | 1–64 ASCII characters matching [A-Za-z0-9._-]; must match a configured trusted issuer key |

Unknown header members, crit, remote key references (jku, x5u), empty segments, non-canonical base64url, non-64-byte ES256 signatures and unsupported algorithms are rejected.

## 3. Device credential claim profile

The payload has exactly the following members; missing, duplicate, malformed, incorrectly typed or unsupported members are rejected.

| Claim | Type | Constraint |
|---|---|---|
| iss | string | Exactly https://berkahtigaputeri.co.id |
| aud | string | Exactly berkah-pos-device-peer |
| sub | string | Device ID; 8–128 characters [A-Za-z0-9_-] |
| jti | string | Unique credential serial; 32–64 characters [A-Za-z0-9_-] |
| merchant_id | string | Merchant ID; 8–128 characters [A-Za-z0-9_-] |
| store_id | string | Store ID; 8–128 characters [A-Za-z0-9_-] |
| installation_id | string | Installation ID; 8–128 characters [A-Za-z0-9_-] |
| device_role | string | INVENTORY_AUTHORITY or POS_REPLICA |
| capabilities | string array | Exact role allowlist, with no duplicates or unknown claims |
| authority_epoch | integer | Non-negative safe integer; checked against current trust state |
| device_key_sha256 | string | Lowercase 64-character hex SHA-256 digest of the enrolled device public-key SPKI |
| credential_version | integer | Positive safe integer; version 1 in this foundation profile |
| challenge_id | string | 8–128 character opaque, one-use server challenge ID |
| challenge_nonce_sha256 | string | Unpadded base64url SHA-256 digest of the challenge nonce (43 characters) |
| protocol_version | integer | Exactly 1 |
| iat | integer | Issuer time in Unix seconds |
| nbf | integer | Unix seconds; within ±30 seconds of iat |
| exp | integer | Exactly iat + 604800 seconds (seven days), and greater than iat |

The issuer generates jti from 32 cryptographically random bytes. IDs are opaque and case-sensitive. No IP address, MAC, SSID, IMEI, device clock, label or network location is an identity claim.

Role capabilities are exact, not additive:

- INVENTORY_AUTHORITY: READ_CATALOG, READ_STOCK_PROJECTION, WRITE_CANONICAL_STOCK, ACCEPT_STOCK_COMMANDS.
- POS_REPLICA: READ_CATALOG, READ_STOCK_PROJECTION, SUBMIT_STOCK_COMMAND.

A replica is never granted canonical stock-write capability. The device public-key binding is checked by comparing the credential fingerprint to the public key enrolled by proof of possession and to the local installation's own Keystore key identity.

## 4. Signer and verifier boundaries

DeviceCredentialSigner is the narrow server-side signing interface. Its ES256 implementation receives the issuer private JWK only from the Pages Function environment binding OCDE_ISSUER_PRIVATE_JWK_JSON; the key is imported for signing only and is never returned by an API. The key ID comes from the server-side OCDE_ISSUER_KEY_ID setting. Missing or malformed issuer configuration must fail closed.

Android's DeviceCredentialVerifier is a separate data boundary and accepts only a public P-256 JWK. Android requires the issuer key ID to match the configured pin and rejects any private d component. The app's own device private key remains non-exportable in Android Keystore; it is not an issuer key.

A self-signed peer credential is not trusted. A peer's public key proves possession only; it does not prove Owner approval, merchant/store membership, role or current authority generation. Trust derives from a signature by the pinned issuer plus the Owner-approved same-store roster and matching key fingerprint.

## 5. Time and offline verification

Initial credential receipt is bound to a server-issued one-use challenge and nonce. The issuer timestamp is compared to the server challenge issuance time with a bounded ±120-second tolerance. Wall-clock values supplied by the Android device are not accepted as authoritative issuance time.

For offline high-risk authorization, the existing Android trust policy anchors the signed trust snapshot's issuer time to SystemClock.elapsedRealtime() when received. The accepted snapshot lease is at most five minutes. The wall clock is not used to extend the lease; if elapsed realtime moves backwards (for example, after reboot), freshness is unavailable and high-risk actions fail closed until a fresh issuer-signed snapshot is acquired. Trust version and authority epoch are monotonic counters and complement time validity; they do not replace signature verification or replay protection.

An offline terminal cannot learn an immediate revocation before receiving updated trust state. Its high-risk authorization is bounded by the five-minute trust lease. The later LAN distribution work is responsible for accelerating same-store delivery; this document does not claim that it is implemented.

## 6. Key identifier and rotation

kid selects a configured, explicitly trusted issuer key; it is not a URL and never triggers remote key retrieval. The current Android configuration pins one public JWK and one key ID, so overlapping key rotation is not yet implemented.

Safe single-pin rotation therefore requires a coordinated cutover: publish and verify the new public key/key ID in the Android release configuration, distribute and validate the updated APK on the intended terminals, then switch the Pages Function private secret and key ID to the matching pair. Keep the prior key isolated for controlled recovery only; do not silently accept an unknown kid. A future overlapping rotation must add an explicit bounded key ring with old/new kid allowlists and test the overlap/retirement sequence before deployment.

## 7. Operational and infrastructure evidence

Repository source defines the expected Cloudflare Pages secret and Android public-only build variables. Repository source cannot prove that production/preview D1 bindings, the issuer private secret, the matching public JWK and key ID have been provisioned. Those environment settings require independent Owner-side verification. No issuer private key, production key material or stable signing fixture belongs in Git.

## 8. Scope exclusions

This foundation does not add a new server, D1 operational data, dependency, Android network permission, UI flow, migration, credential refresh route, suspension/revocation workflow, LAN broadcast, TLS/mTLS transport, or Room replay persistence. It does not change offline-first POS data ownership.

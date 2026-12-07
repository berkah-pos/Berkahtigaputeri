# OCDE Cloudflare Provisioning Runbook

This runbook records manual infrastructure tasks required after source review. No Cloudflare setting is changed by this document.

## Required infrastructure

- Cloudflare Pages project connected to `berkah-pos/Berkahtigaputeri` through Git integration.
- D1 database dedicated to **administrative enrollment metadata only**.
- Production and Preview Pages Functions binding: `DB` -> the dedicated D1 database.
- Issuer signing private JWK stored as the Cloudflare Pages secret `OCDE_ISSUER_PRIVATE_JWK_JSON`.
- Matching public-only issuer JWK stored as non-secret Cloudflare Pages variable `OCDE_ISSUER_PUBLIC_JWK_JSON` and supplied to Android builds as non-secret repository variable `BTP_OCDE_ISSUER_PUBLIC_JWK`; neither public value contains private component `d`.
- Key ID supplied as Android repository variable `BTP_OCDE_ISSUER_KEY_ID` must match Pages `OCDE_ISSUER_KEY_ID`.
- One-time bootstrap secret stored temporarily as Cloudflare secret `OCDE_BOOTSTRAP_SECRET`; remove it immediately after first-admin bootstrap.
- No operational merchant database, stock API, sales endpoint, transaction relay or cloud inventory service.

## Provisioning order

1. Create a D1 database with an OCDE control-plane-only purpose.
2. Apply migrations in order: `0001_ocde_control_plane.sql`, `0002_ocde_enrollment_security.sql`, `0003_ocde_owner_enrollment.sql`, `0004_ocde_atomic_authority_approval.sql`, `0005_ocde_credential_lifecycle.sql`, `0006_ocde_credential_idempotency_and_audit.sql`, `0007_ocde_two_phase_device_key_rotation.sql`, `0008_ocde_signed_revocation_statement.sql`, `0009_ocde_device_control_plane_checkin.sql`, and `0010_ocde_atomic_authority_handover.sql`. Migration 0003 creates `ocde_enrollment_claim_challenges` without a device FK because the claim challenge is created before the device row; status/credential challenges remain in the FK-bound `ocde_device_challenges`. Migration 0009 stores only the latest successful device-authenticated control-plane status check-in; it is not evidence of revocation delivery over the store LAN. Migration 0010 enforces the existing one-Authority-per-store handover contract with a store pointer/epoch compare-and-swap and same-statement device-role triggers; it rejects suspended or stale-epoch replica targets and rolls back the full statement on trigger failure. Check the D1 migration ledger before applying; never reapply a migration blindly.
3. Configure the `DB` binding in both Preview and Production Pages environments.
4. Generate a P-256 issuer keypair in an approved secure environment. Store only the private JWK in Pages secret `OCDE_ISSUER_PRIVATE_JWK_JSON`. Publish the matching **public-only** JWK in Android repository variable `BTP_OCDE_ISSUER_PUBLIC_JWK`; it must not contain private component `d`. Set `BTP_OCDE_ISSUER_KEY_ID` and Pages `OCDE_ISSUER_KEY_ID` to the same identifier. Verify the pair using a signed test vector before issuing a distributable APK.
5. Configure the first platform administrator using the one-time bootstrap secret. Remove the bootstrap secret after successful bootstrap and confirm the bootstrap endpoint fails closed.
6. Configure the issuer private key and bootstrap secret independently for Preview and Production. The current opaque-session implementation does not consume a separate session-signing secret.
7. Verify login, invitation issue/revoke/expiry, P-256 enrollment challenge/proof, single-use claim, Owner-only approve/deny/suspend/resume/revoke, seven-day ES256 credential issuance/renewal, Owner-approved two-phase key rotation (old-key and new-key proofs, prepare/activate, atomic old-key retirement, lost-response recovery), five-minute signed trust snapshots, exact JWS key/scope/nonce verification, and trust-version invalidation on Preview.
8. Ensure the Android APK uses the public JWK/key ID matching the selected environment. If the public key is absent or mismatched, the APK must remain fail-closed; Owner approval alone must not be displayed as an active credential.
9. Deploy only through the existing Cloudflare Pages Git integration after PR review and merge authorization.


## Phase 08 credential lifecycle

- Device credentials are application-scoped ES256 JWS values (not X.509 certificates or TLS client certificates). Required claims bind issuer, audience, serial `jti`, merchant/store/device/installation, role, exact capability set, public-key fingerprint, credential version, authority epoch, challenge ID, challenge nonce hash, `iat`, `nbf` and `exp`.
- Credential lifetime is 7 days. Renewal is opened only within the final 24 hours of validity (or when no current credential exists). The Android client must not rotate the serial on every status refresh.
- Re-issuance signs the candidate first, then performs a conditional database update scoped to the same merchant/store/device/installation, enrollment public-key fingerprint, role, authority epoch, and prior credential version/serial. A failed signer must not invalidate the currently stored credential.
- The credential challenge ID and signed credential expiry are stored with the current serial. Replaying the exact consumed challenge/proof returns the same still-current JWS; a superseded serial, changed epoch/key, suspended/revoked device, or expired credential cannot be replayed. A partial/concurrent request cannot create two active serials.
- Current and newly enrolled device public-key fingerprints use lowercase 64-character SHA-256 hex over the DER SPKI bytes. Existing rows created with the prior Base64URL fingerprint encoding are converted only after the server recomputes and matches the legacy digest against the stored SPKI. Each conversion advances the store trust version.
- Revocation/trust snapshots are issuer-signed ES256 JWS values scoped to merchant/store, authority epoch and monotonic `trust_version`, with the same-store device roster and a maximum 5-minute lifetime. The outer snapshot carries `revocation_version = trust_version` and embeds `revocation_statements[]`; each suspended/revoked device statement is a separately issuer-signed compact ES256 JWS with its own `kid`, stable statement ID, merchant/store/device/installation scope, credential serial, SPKI SHA-256 fingerprint, status, bounded Owner reason code, revocation version, authority epoch, original credential authority epoch and issue/effective timestamps. The statements contain identity/authorization metadata only—not inventory or transaction data.
- Android verifies the issuer signature against the pinned public-only JWK and binds initial receipt to the fresh server challenge/nonce. It stores the last-known trust version and uses `SystemClock.elapsedRealtime()` to age the cache; a cache older than 5 minutes, an expired snapshot, or a monotonic-clock reset after reboot fails closed for high-risk commands. Android wall-clock changes are not used to extend validity.
- The Inventory Authority relay contract accepts only a newer, still-unexpired issuer-signed snapshot for the same store from the previously trusted Authority identity. The prior monotonic time anchor is bounded to 24 hours per boot; the incoming signed snapshot must still be within its own five-minute server validity. A relay cannot sign or extend a snapshot.
- Current Phase 08 adds verification and a relay acceptance entry point. It does not add the LAN transport/broadcast adapter or atomically persist command sequence/nonce replay state in Room; those are required before claiming end-to-end rapid intra-store distribution. Until then, peers without a fresh accepted snapshot must fail closed for high-risk commands.
- Owner suspension is a reversible metadata state backed by `suspended_at_epoch_ms`; resumption clears the prior credential serial so a fresh signed credential is mandatory. Revocation remains permanent. An Inventory Authority must be handed over before suspend/revoke.
- Lifecycle audit rows record actor type/admin or device, reason code, merchant/store/device, prior credential serial where available, and authority epoch. Credential issuance/renewal audit actor is the authenticated device identity after successful Keystore proof.
- Provision and verify the issuer private JWK only as a Cloudflare secret; the Android build receives only a matching public JWK and key ID. Do not create test fixtures or artifacts containing a production private key.


## Phase 08.2 two-phase key rotation and health verification

- Android creates the replacement P-256 key inside Android Keystore under a distinct alias. Neither private key is exported. The client proves possession of both the currently registered key and replacement key over the same canonical request message.
- Server state progresses only through `CHALLENGE_ISSUED → PENDING_OWNER_APPROVAL → OWNER_APPROVED → PREPARED → ACTIVATED`. Owner denial is terminal for that request; the current key remains active. Only an authenticated Owner may approve/deny a pending replacement.
- The `PREPARED` row holds a candidate ES256 credential bound to the replacement fingerprint. It is not active yet. Activation requires fresh signatures from both keys and atomically swaps the current public-key binding, credential serial and credential version. The database trigger aborts the transition if the old key, credential serial/version, device status, store or installation binding changed.
- After `ACTIVATED`, the old credential is no longer present in the current device row and no longer matches the signed roster. The old Android Keystore alias is deleted only after the client verifies the issuer-signed credential and trust snapshot, commits the replacement identity metadata, and confirms durable local state.
- Android stores the rotation journal in Preferences DataStore. It contains only public metadata, challenge nonces, proof signatures and the public issuer-signed candidate credential. It never contains private key material. A lost prepare/activate response is retried with the exact same request; an already activated transition can be recovered with proof from the replacement key.
- The Owner device list shows the new-key fingerprint suffix and request state. Owner approval/denial is audited with actor type, decision reason, current credential serial and authority epoch.
- `GET /api/ocde/health` returns only readiness booleans (never JWK values or secret contents). It verifies the D1 binding, required 0006–0008 schema columns/indexes/triggers, usable P-256 private signer, presence of a public-only JWK, equality of public coordinates, and issuer key ID configuration. HTTP 503 means one or more infrastructure gates remain unavailable.
- Configure `OCDE_ISSUER_PUBLIC_JWK_JSON` as a **non-secret** Pages variable containing only `kty`, `crv`, `x`, and `y`; configure `OCDE_ISSUER_PRIVATE_JWK_JSON` as a Pages secret. The health endpoint performs in-memory key-pair matching and does not return either JWK. The value of `OCDE_ISSUER_KEY_ID` still must match the Android build variable `BTP_OCDE_ISSUER_KEY_ID`.
- A successful Pages preview deployment is not proof that the correct D1 database/migrations or issuer secrets are configured. Record the live health response for both Preview and Production; never publish secret values.

## Security requirements

- Never commit D1 database ID, private signing key, session secret, password, bootstrap token or production data.
- Never put secrets in QR payloads, query parameters, clipboard contents, screenshots, logs or GitHub artifacts. QR contains only the short-lived one-time invitation token.
- Keep admin/device API responses `Cache-Control: no-store`.
- Test foreign merchant/store substitution, bad proof, invitation replay, concurrent claim, expiry, Owner approval gating, credential-key binding, credential retry/idempotency, two-phase rotation, immutable revocation metadata and nested signed revocation statements.
- Never create an operational stock/transaction path in Pages Functions or D1.
- Record configuration owner, date, environment, public key ID/fingerprint and verification evidence without exposing private key values.

## Current status

This runbook is not evidence that D1, bindings, secrets, administrator credentials, public-key variables or production deployment have been configured. Those items remain unverified and block production enrollment until completed by the infrastructure owner.

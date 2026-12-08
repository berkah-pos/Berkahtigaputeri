# OCDE Cloudflare Provisioning Runbook

This runbook records manual infrastructure tasks required after source review. No Cloudflare setting is changed by this document.

## Required infrastructure

- Cloudflare Pages project connected to `berkah-pos/Berkahtigaputeri` through Git integration.
- D1 database dedicated to **administrative enrollment metadata only**.
- Production and Preview Pages Functions binding: `DB` -> the dedicated D1 database.
- Issuer signing private JWK stored as the Cloudflare Pages secret `OCDE_ISSUER_PRIVATE_JWK_JSON`.
- Matching public-only issuer JWK supplied to Android builds as non-secret repository variable `BTP_OCDE_ISSUER_PUBLIC_JWK`; key ID supplied as `BTP_OCDE_ISSUER_KEY_ID` must match Pages `OCDE_ISSUER_KEY_ID`.
- One-time bootstrap secret stored temporarily as Cloudflare secret `OCDE_BOOTSTRAP_SECRET`; remove it immediately after first-admin bootstrap.
- No operational merchant database, stock API, sales endpoint, transaction relay or cloud inventory service.

## Provisioning order

1. Create a D1 database with an OCDE control-plane-only purpose.
2. Apply migrations in order: `0001_ocde_control_plane.sql`, `0002_ocde_enrollment_security.sql`, `0003_ocde_owner_enrollment.sql`, and `0004_ocde_atomic_authority_approval.sql`. Migration 0003 creates `ocde_enrollment_claim_challenges` without a device FK because the claim challenge is created before the device row; status/credential challenges remain in the FK-bound `ocde_device_challenges`. Check the D1 migration ledger before applying; never reapply a migration blindly.
3. Configure the `DB` binding in both Preview and Production Pages environments.
4. Generate a P-256 issuer keypair in an approved secure environment. Store only the private JWK in Pages secret `OCDE_ISSUER_PRIVATE_JWK_JSON`. Publish the matching **public-only** JWK in Android repository variable `BTP_OCDE_ISSUER_PUBLIC_JWK`; it must not contain private component `d`. Set `BTP_OCDE_ISSUER_KEY_ID` and Pages `OCDE_ISSUER_KEY_ID` to the same identifier. Verify the pair using a signed test vector before issuing a distributable APK.
5. Configure the first platform administrator using the one-time bootstrap secret. Remove the bootstrap secret after successful bootstrap and confirm the bootstrap endpoint fails closed.
6. Configure the issuer private key and bootstrap secret independently for Preview and Production. The current opaque-session implementation does not consume a separate session-signing secret.
7. Verify login, invitation issue/revoke/expiry, P-256 enrollment challenge/proof, single-use claim, Owner-only approve/deny/revoke, signed status polling, and JWS key/scope verification on Preview.
8. Ensure the Android APK uses the public JWK/key ID matching the selected environment. If the public key is absent or mismatched, the APK must remain fail-closed; Owner approval alone must not be displayed as an active credential.
9. Deploy only through the existing Cloudflare Pages Git integration after PR review and merge authorization.

## Security requirements

- Never commit D1 database ID, private signing key, session secret, password, bootstrap token or production data.
- Never put secrets in QR payloads, query parameters, clipboard contents, screenshots, logs or GitHub artifacts. QR contains only the short-lived one-time invitation token.
- Keep admin/device API responses `Cache-Control: no-store`.
- Test foreign merchant/store substitution, bad proof, invitation replay, concurrent claim, expiry, Owner approval gating, credential-key binding and revocation.
- Never create an operational stock/transaction path in Pages Functions or D1.
- Record configuration owner, date, environment, public key ID/fingerprint and verification evidence without exposing private key values.

## Current status

This runbook is not evidence that D1, bindings, secrets, administrator credentials, public-key variables or production deployment have been configured. Those items remain unverified and block production enrollment until completed by the infrastructure owner.

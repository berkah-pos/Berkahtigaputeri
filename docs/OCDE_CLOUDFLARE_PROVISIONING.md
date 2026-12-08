# OCDE Cloudflare Provisioning Runbook

This runbook records the manual infrastructure tasks required after the source PR is reviewed. No Cloudflare setting is changed by this document.

## Required infrastructure

- Cloudflare Pages project already connected to `berkah-pos/Berkahtigaputeri` by Git integration.
- D1 database dedicated to **administrative enrollment metadata only**.
- Production and Preview Pages Functions bindings: `DB` -> the D1 database.
- Issuer signing private key stored as a Cloudflare Pages secret, with public verification key pinned in Android.
- Bootstrap secret stored temporarily as a Cloudflare secret for the one-time first-admin setup; remove it immediately after successful bootstrap.
- No operational merchant database, stock API, sales endpoint or relay.

## Provisioning order

1. Create a D1 database with a clearly named OCDE control-plane purpose.
2. Apply `migrations/0001_ocde_control_plane.sql` using Wrangler D1 migration tooling.
3. Configure the `DB` binding for both Preview and Production Pages environments.
4. Generate issuer signing keypair outside the repository. Store only the private key in the Pages secret store; publish the public key as a reviewed source configuration value after fingerprint verification.
5. Configure the first platform administrator using a one-time bootstrap process. Remove/disable the bootstrap path immediately after use.
6. Configure the issuer private key and one-time bootstrap secret independently for Preview and Production. The current opaque-session implementation does not consume a separate session-signing secret.
7. Verify login, invite, claim, owner approval, credential issue and revoke through API-level tests.
8. Deploy only by the existing Pages Git integration after PR review and merge authorization.

## Security requirements

- Never commit D1 database ID, private signing key, session secret, password, bootstrap token or production data.
- Never put secrets in query parameters, screenshots, logs or GitHub artifacts.
- Keep admin and device API responses `Cache-Control: no-store`.
- Test foreign merchant/store ID denial and invitation replay before enabling owner enrollment.
- Do not enable or configure an operational stock/transaction data path.
- Record the configuration owner, date, environment and verification evidence without exposing secret values.

## Current status

This file is an execution runbook, not proof that D1, bindings, secrets, administrator credentials or production deployment have been configured. Those items remain blocked until actual Cloudflare access and verification are available.

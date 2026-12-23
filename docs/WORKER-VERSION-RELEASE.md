# BERKAH POS Worker pinned version release

## Purpose

The manual workflow `.github/workflows/worker-version-release.yml` checks out the release orchestrator from `main`, then creates a detached worktree at the explicitly supplied full Git commit SHA. Worker tests, config validation, dry-run compilation and candidate upload run from that pinned source. The workflow uses `wrangler versions upload`; it does not deploy the version or change Production traffic.

## One-time GitHub Environment setup

Create Environment `worker-version-release` in `berkah-pos/Berkahtigaputeri` and add secret `CLOUDFLARE_API_TOKEN`.

Use a Cloudflare account-scoped token with Workers Scripts Write and Workers Scripts Read for the account hosting `berkah-pos-licensing`. The workflow uses it to upload one version and read back version metadata/ETag. It does not need D1 Write, D1 migration, DNS, R2, or secret-value read permissions. Apply Environment approval/review controls and use a temporary token. Never put its value in source, workflow inputs, logs, release assets or chat.

## Run

1. Open Actions → Licensing Worker pinned version release record → Run workflow.
2. Select `main`.
3. Enter a full 40-character commit SHA reachable from `main`. The initial default is `6ee292613c165ee761507029e53a386938e4aeeb`; review the selected source before using another SHA.
4. Enter `UPLOAD_VERSION_ONLY` as confirmation.
5. Review the completed run and its GitHub Release titled `Worker candidate … — NOT DEPLOYED`.

## Release record fields

- `source.commit_sha`: exact Worker source commit built and uploaded.
- `build.build_id`: GitHub Actions run ID, with run attempt and run URL.
- `build.workflow_sha`: commit containing the release workflow/helper. This is distinct from the Worker source SHA.
- `cloudflare.worker_version_id`: Version ID returned by Wrangler structured output and independently confirmed by the GA Version API.
- `cloudflare.script_etag`: exact ETag string read through the legacy Script Version API compatibility path.
- `cloudflare_workers_build_id`: `null`, because this workflow uses GitHub Actions, not Cloudflare Workers Builds integration.

## Cloudflare version metadata and ETag read-back

The helper performs two read-only GET requests after `wrangler versions upload`:

1. **Primary metadata read — current GA API:**  
   `GET /accounts/{account_id}/workers/workers/{worker_id}/versions/{version_id}`  
   This endpoint returns Worker Version identity/metadata. Cloudflare documents `worker_id` as accepting either the Worker ID or name. The helper checks the returned ID and version number against Wrangler's upload output.

2. **ETag compatibility read — legacy/deprecated API:**  
   `GET /accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`  
   The currently published legacy response schema exposes `resources.script.etag`, described as hashed script content. The GA Version API schema currently does not expose that ETag field. The helper therefore reads this one field from the legacy endpoint and requires its Version ID and number to match the GA response exactly. If either API fails, the IDs/numbers differ, or the ETag is absent/invalid, the release record fails closed.

Official references:
- [GA Get Worker Version API](https://developers.cloudflare.com/api/workers/versions/methods/get/)
- [GA Worker Versions endpoints](https://developers.cloudflare.com/api/workers/versions/)
- [Legacy Get Worker Script Version API](https://developers.cloudflare.com/api/workers/legacy/scripts/versions/methods/get/)

The ETag is retained exactly as returned. Cloudflare describes the field as a hash of script content; the published schema does not explicitly specify the hash algorithm. The owner-provided historical values are 64-character hexadecimal strings and have been referred to as SHA-256 fingerprints in the readiness inventory, but the workflow does not independently assert an undocumented algorithm.

This temporary dual-read is a compatibility dependency on a deprecated endpoint solely for ETag retrieval. Revisit it if Cloudflare adds an ETag field to the GA Version API or removes the legacy endpoint; do not silently replace the ETag with a locally calculated digest unless equivalence is demonstrated.

## Safety boundary

The workflow validates the pinned Worker identity, entry point, `workers_dev=false`, compatibility date, Production routes and Production D1 UUID; installs lockfile-pinned dependencies, runs Worker tests, compiles with Wrangler dry-run, and uploads an undeployed version using `wrangler versions upload --keep-vars --strict`. `--keep-vars` preserves dashboard-managed non-secret variables; existing secrets are not included or read by the workflow.

There is no `wrangler deploy`, `wrangler versions deploy`, D1 migration/export/restore, secret mutation, payment, email, or traffic-promotion operation in this workflow. The candidate is not approved for promotion until its source, ETag, bindings/configuration and separate acceptance gates are reviewed.

## Historical Version 76 source SHA: provenance limit and local rebuild experiment

The owner reviewed the Cloudflare account audit-log window for the active Version 76 deployment on 2026-12-21. The sequence records a script update, deployment, settings patch, schedules operation, and route delete/create operations. It records the Version ID, a Cloudflare `script_tag`, a deployment ID and the actor, but no Git commit SHA, branch, repository, or source annotation. The owner also reports no connected Workers Builds configuration/history/trigger at that time and no commit annotation on the 101 retained versions.

**Conclusion:** the exact historical Git source SHA is absent from the retained platform evidence and cannot be recovered from those records. This is a provenance-data limitation, not an outstanding access request. Do not label a time-correlated commit as the proven source of Version 76.

### Bounded candidate snapshot

The latest full repository commit before the owner-supplied update timestamp `2026-12-21T13:58:43Z` is:

- Full repository snapshot: `ecdc55d3c2518facca717e5d54ebba4df049f277`.
- Last commit changing `worker/src`: `54952cf04f6c15b1c20947b2b82c0d1470acbb83`.
- Last commit changing `worker/wrangler.toml`: `58d2c2e9800f3365a0787074d16404338b64d883`.
- Last root `package.json` / `package-lock.json` change before that window: `c43130dd306f4e5b8c2ec314f8fb7cb837a1becd`.

Start the rebuild experiment from the full repository snapshot `ecdc55d…`, because it is the last repository tree before the update. That tree's Worker runtime source was last changed by `54952cf…`; the `ecdc55d…` commit itself did not modify `worker/src/*`.

### Safe local build-equivalence experiment

Cloudflare documents `wrangler deploy --dry-run --outdir=...` as a compile-only operation that does not deploy, and as a way to inspect the exact bundle Wrangler generated. See [Wrangler deploy command](https://developers.cloudflare.com/workers/wrangler/commands/workers/) and [Wrangler bundling](https://developers.cloudflare.com/workers/wrangler/bundling/).

Run this only in a local clone. Use a detached worktree so the main checkout is untouched:

```bash
REPO="$HOME/Berkahtigaputeri"
WT="$HOME/berkah-pos-worker76-rebuild"
SOURCE_SHA="ecdc55d3c2518facca717e5d54ebba4df049f277"
EXPECTED_ETAG="18570de087160c524b6463cb15c5be46e8ad273f05ca024a426714bafbddadae"

# Set only after finding independent evidence of the exact historical Wrangler version.
WRANGLER_VERSION=""

git -C "$REPO" worktree add --detach "$WT" "$SOURCE_SHA"
cd "$WT"

: "${WRANGLER_VERSION:?Set the historically evidenced Wrangler version first}"
npx --yes "wrangler@$WRANGLER_VERSION" --version

rm -rf .verify
npx --yes "wrangler@$WRANGLER_VERSION" deploy \
  --dry-run \
  --outdir=.verify \
  --config worker/wrangler.toml

# Inspect the emitted files first; do not assume every toolchain emits one file.
find .verify -maxdepth 2 -type f -print

# Use this only after confirming index.js is the complete script content
# represented by the Cloudflare script ETag for this single-bundle output.
test -s .verify/index.js
ACTUAL_ETAG="$(sha256sum .verify/index.js | awk '{print $1}')"
printf 'expected=%s\nactual=%s\n' "$EXPECTED_ETAG" "$ACTUAL_ETAG"
test "$ACTUAL_ETAG" = "$EXPECTED_ETAG"
```

### Interpretation rules

- This experiment must use the same historical Wrangler version, Node/npm environment, dependency resolution, `worker/wrangler.toml`, compatibility date (`2026-12-17`), build configuration and bundling behavior as the original update. The historical Wrangler version is not established by the root lockfile; the current pinned release workflow's Wrangler 4.173.1 is not evidence of the 2026-12-21 CLI version.
- Cloudflare describes `resources.script.etag` as “Hashed script content”, but the published API field schema does not explicitly specify the algorithm or canonical byte representation. A direct SHA-256 of `.verify/index.js` is a testable hypothesis, not an API guarantee. See [Get Worker Script Version API](https://developers.cloudflare.com/api/workers/legacy/scripts/versions/methods/get/).
- If Wrangler emits additional executable modules, hashing only `index.js` may not represent the full script content. Confirm the emitted bundle shape and canonical representation before interpreting a mismatch.
- A match under a verified historical toolchain demonstrates that the candidate tree reproduces the same script artifact fingerprint. It does not restore a missing audit-log commit field or prove uniqueness if a different commit builds to identical bytes.
- If the historical CLI version or ETag canonicalization cannot be established, a mismatch is **INCONCLUSIVE**, not a rejection of the candidate.
- Keep `--dry-run`. Do not run a real `wrangler deploy`, `wrangler versions upload`, or any deployment/promotion operation during this historical comparison.

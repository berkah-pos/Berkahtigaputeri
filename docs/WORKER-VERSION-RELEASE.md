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

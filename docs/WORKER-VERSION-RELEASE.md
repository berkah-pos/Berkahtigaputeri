# BERKAH POS Worker pinned version release

## Purpose

The manual workflow `.github/workflows/worker-version-release.yml` checks out the release orchestrator from `main`, then creates a detached worktree at the explicitly supplied full Git commit SHA. Worker tests, config validation, dry-run compilation and candidate upload run from that pinned source. The workflow uses `wrangler versions upload`; it does not deploy the version or change Production traffic.

## One-time GitHub Environment setup

Create Environment `worker-version-release` in `berkah-pos/Berkahtigaputeri` and add secret `CLOUDFLARE_API_TOKEN`.

Use a Cloudflare account-scoped token with Workers Scripts Write and Workers Scripts Read for the account hosting `berkah-pos-licensing`. The workflow uses it to upload one version and read back version metadata. It does not need D1 Write, D1 migration, DNS, R2, or secret-value read permissions. Apply Environment approval/review controls and use a temporary token. Never put its value in source, workflow inputs, logs, release assets or chat.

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
- `cloudflare.worker_version_id`: Version ID returned by Wrangler structured output.
- `cloudflare.script_etag_sha256`: script ETag read back from Cloudflare version metadata.
- `cloudflare_workers_build_id`: `null`, because this workflow uses GitHub Actions, not Cloudflare Workers Builds integration.

The JSON and Markdown records are attached to a uniquely tagged GitHub Release whose tag points to the exact Worker source SHA.

## Safety boundary

The workflow validates the pinned Worker identity, entry point, `workers_dev=false`, and Production D1 UUID; installs lockfile-pinned dependencies, runs Worker tests, compiles with Wrangler dry-run, and uploads an undeployed version using `wrangler versions upload --keep-vars --strict`. `--keep-vars` preserves dashboard-managed non-secret variables; existing secrets are not included or read by the workflow.

There is no `wrangler deploy`, `wrangler versions deploy`, D1 migration/export/restore, secret mutation, payment, email, or traffic-promotion operation in this workflow. The candidate is not approved for promotion until its source, ETag, bindings/configuration and separate acceptance gates are reviewed.

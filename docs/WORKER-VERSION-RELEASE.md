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

## Historical Version 76 source SHA and content-byte rebuild experiment

The owner reviewed the Cloudflare account audit-log window for the active Version 76 deployment on 2026-12-21. The sequence records a script update, deployment, settings patch, schedules operation, and route delete/create operations. It records the Version ID, a Cloudflare `script_tag`, a deployment ID and actor, but no Git commit SHA, branch, repository, or source annotation. The owner also reports no connected Workers Builds configuration/history/trigger at that time and no commit annotation on the 101 retained versions.

**Conclusion:** the exact historical Git source SHA is absent from the retained platform evidence and cannot be recovered from those records. This is a provenance-data limitation, not an outstanding access request. Do not label a time-correlated commit as the proven source of Version 76.

### Bounded candidate snapshot

The latest full repository commit before the owner-supplied update timestamp `2026-12-21T13:58:43Z` is:

- Full repository snapshot: `ecdc55d3c2518facca717e5d54ebba4df049f277`.
- Last commit changing `worker/src`: `54952cf04f6c15b1c20947b2b82c0d1470acbb83`.
- Last commit changing `worker/wrangler.toml`: `58d2c2e9800f3365a0787074d16404338b64d883`.
- Last root `package.json` / `package-lock.json` change before that window: `c43130dd306f4e5b8c2ec314f8fb7cb837a1becd`.

These are bounded rebuild candidates, not historical deployment provenance. The full repository snapshot is the tree to reproduce first; its Worker runtime source was last changed by `54952cf…`.

### Owner-supplied Version 76 content-byte fingerprint

The owner reports retrieving the active script from Cloudflare's legacy `GET /accounts/{account_id}/workers/scripts/{script_name}/content/v2` endpoint. The extracted `index.js` was reported as **179,146 bytes**. Cloudflare documents this endpoint as Deprecated and as fetching Worker script content only. Its documented path does not accept a historical Version ID selector. See [Get Worker Script Content](https://developers.cloudflare.com/api/workers/legacy/scripts/content/methods/get/).

Owner-reported SHA-256 results:

| Input | SHA-256 | Matches Cloudflare ETag? |
|---|---|---|
| `index.js` as served | `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1` | No |
| CRLF-normalized | `63a837d810482164dc09b9a5e2e98fafa8fbc122816cca5789e4d91e8f6241d2` | No |
| LF-normalized | Same as as-served | No |
| Trailing newline removed | `c864da6a63eb415463206ca64e7f26245abd5d582748ca7f9c835d0a818ca608` | No |
| Newline appended | `da8d5c131b5e28209c91e28f207829f136f60e8a5dfef0c14d5711bcd8b20cd5` | No |
| Entire multipart response | `f0231352adfb71891a021d130987290bf72ffda3be02f257a54163ca130bafe8` | No |

Version 76 Cloudflare ETag remains `18570de087160c524b6463cb15c5be46e8ad273f05ca024a426714bafbddadae`.

These byte tests reject the earlier assumption that the Cloudflare ETag is the direct SHA-256 of the downloaded `index.js` or the tested normalized/multipart variants. Cloudflare describes the ETag as “Hashed script content”, but the published schema does not specify the exact algorithm or canonical input. Do not infer that it includes bindings or metadata; that remains unverified. Keep the ETag separate from a local content hash.

### Corrected local build-equivalence experiment

The target for this experiment is the SHA-256 of the **as-served Version 76 script bytes**, not its Cloudflare ETag:

`10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.

First, inspect owner-local npm logs and shell history for independent evidence of the historical Wrangler CLI version. That version is not present in the retained Cloudflare metadata; do not assume the current pinned Wrangler 4.173.1 was used for the 2026-12-21 upload.

Run only in a local clone and use a detached worktree:

```bash
REPO="$HOME/Berkahtigaputeri"
WT="$HOME/berkah-pos-worker76-rebuild"
SOURCE_SHA="ecdc55d3c2518facca717e5d54ebba4df049f277"
SERVED_INDEX="$HOME/worker76-content-v2/index.js"
EXPECTED_CONTENT_SHA256="10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1"
WRANGLER_VERSION=""

# Verify the locally retained content/v2 extraction first.
test -s "$SERVED_INDEX"
SERVED_SHA256="$(sha256sum "$SERVED_INDEX" | awk '{print $1}')"
test "$SERVED_SHA256" = "$EXPECTED_CONTENT_SHA256"

# Set WRANGLER_VERSION only after finding independent historical evidence.
: "${WRANGLER_VERSION:?Set the historically evidenced Wrangler version first}"
git -C "$REPO" worktree add --detach "$WT" "$SOURCE_SHA"
cd "$WT"

npx --yes "wrangler@$WRANGLER_VERSION" --version
rm -rf .verify
npx --yes "wrangler@$WRANGLER_VERSION" deploy \
  --dry-run \
  --outdir=.verify \
  --config worker/wrangler.toml

find .verify -maxdepth 2 -type f -print

# Only valid if index.js is the complete emitted script corresponding
# byte-for-byte to the extracted content/v2 index.js.
test -s .verify/index.js
BUILT_SHA256="$(sha256sum .verify/index.js | awk '{print $1}')"
printf 'served_content_sha256=%s\nbuilt_index_sha256=%s\n' "$SERVED_SHA256" "$BUILT_SHA256"
test "$BUILT_SHA256" = "$EXPECTED_CONTENT_SHA256"
```

### Interpretation limits

- Cloudflare's `content/v2` endpoint is Deprecated and does not expose a Version ID selector in its documented route. The recorded byte hash applies to Version 76 only because the owner reports Version 76 was active when the content was retrieved. It cannot retrieve Version 96 or other inactive historical versions through a version-specific selector.
- Confirm that `.verify/index.js` is the complete emitted script matching the downloaded `index.js`. If Wrangler emits additional executable modules or files, comparing one file is incomplete.
- An exact match under the same source tree, historical Wrangler version, Node/npm environment, dependencies, `worker/wrangler.toml`, compatibility date (`2026-12-17`), and bundling inputs demonstrates **artifact-byte equivalence under the tested toolchain**. It does not restore a missing audit-log commit field or prove the commit was the unique historical source; multiple commits can generate identical bytes.
- If the historical Wrangler version or build environment cannot be established, a mismatch is **INCONCLUSIVE**.
- Cloudflare script ETag is a separate version fingerprint for this experiment. Never compare it directly with `sha256sum` of a local file.
- Keep `--dry-run`. No `wrangler deploy` without `--dry-run`, `wrangler versions upload`, version promotion, or Production traffic change is part of this experiment.

The exact historical source SHA for Version 76 remains **UNRECOVERABLE FROM RETAINED PLATFORM EVIDENCE**. A successful local match can establish only artifact-byte equivalence, not retroactive deployment provenance.

## Version 76 content-byte verification — v3 replacement procedure

This procedure supersedes any older script that compares a local SHA-256 directly with the Cloudflare Worker ETag.

### Evidence values

- Active Version 76 Cloudflare ETag: `18570de087160c524b6463cb15c5be46e8ad273f05ca024a426714bafbddadae`. Keep this as a separate Cloudflare version fingerprint.
- Owner-reported SHA-256 of the active Version 76 `index.js` bytes: `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.
- Owner-reported byte count: `179146`.
- Bounded full repository snapshot: `ecdc55d3c2518facca717e5d54ebba4df049f277`.
- Required compatibility date in `worker/wrangler.toml`: `2026-12-17`.

The ETag must not be supplied as `EXPECTED_CONTENT_SHA256`. The v3 procedure compares only the local generated `index.js` bytes against the owner-reported served-content SHA-256.

### Owner-local Wrangler discovery

The actual 21 December Wrangler version is not in the retained Cloudflare deployment/audit evidence or the historical root lockfile reviewed so far. The earlier v2 verification script was not present in the current conversation files, Project Library search, or active working directory; v3 is a fresh replacement and not a byte-for-byte audit of v2.

Run the sanitized helper on the owner's Termux device:

```bash
python3 discover-wrangler-version.py
```

It scans npm debug-log timestamps and common Bash/Zsh/Fish/Termux history files and prints only timestamps, file basenames and extracted version strings. It does not print raw log/history lines or command arguments. A bare `wrangler deploy` without an explicit version is not proof of which binary was used.

### Run the bounded dry-run test

From the owner's local clone root, after extracting the v3 package:

```bash
REPO_PATH="$PWD" WRANGLER_SPEC=wrangler@X.Y.Z ./verify-source-sha-v3.sh
```

Replace `X.Y.Z` only with a version supported by owner-local evidence. If no exact version is found, omit `WRANGLER_SPEC`; the script performs an exploratory Wrangler 4.38.0–4.42.0 sweep. This range is not asserted to be the historical version.

The script:
- creates a detached worktree at the bounded source SHA and does not switch the owner's current branch;
- checks that the pinned config declares compatibility date `2026-12-17`;
- installs the candidate tree's root dependencies with its lockfile using `npm ci`;
- removes `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_API_KEY`, and `CLOUDFLARE_EMAIL` from the Wrangler process;
- runs only `wrangler deploy --dry-run --outdir=...`;
- hashes the generated `index.js` and checks both byte count and SHA-256 against the owner-reported served-content fingerprint;
- records versions, lockfile hash, bundle size/hash, logs and results in a CSV/report directory;
- removes the detached worktree and temporary bundle output on exit.

### Result interpretation

- `ARTIFACT_BYTE_EQUIVALENT`: the generated `index.js` matched the supplied byte count and content SHA-256 under the recorded toolchain. This is **artifact-byte equivalence only**, not recovered historical deployment provenance or proof of a unique source commit.
- `NO_MATCH_INCONCLUSIVE`: the output did not match. If historical Wrangler, Node/npm, dependencies or bundling behavior are unknown, this does not reject the source candidate.
- `INDEX_JS_NOT_UNIQUE`, `BUILD_FAILED`, or `WRANGLER_VERSION_FAILED`: inspect the matching log; no provenance conclusion is available.

No Cloudflare ETag is compared with local SHA-256. No Cloudflare API call, version upload, deploy, promotion, D1 change, secret change, route change or traffic modification is part of this procedure.

## Verifier package v3.0.1 — credential isolation update

The Version 76 content-byte verification package was updated to v3.0.1 after an additional safety review.

- Both `npm ci` and Wrangler now execute under a temporary isolated HOME, XDG config/cache and npm cache.
- The process environment removes common Cloudflare credentials, GitHub tokens and npm tokens before npm lifecycle scripts or Wrangler execute.
- User/global npm configuration files are disabled for those commands, and Wrangler cannot read the owner's existing `~/.wrangler` login configuration.
- The default report directory is `$HOME/verify-source-sha-v3-report`, outside the Git repository clone.
- The only Wrangler build command remains `wrangler deploy --dry-run --outdir=...`. No upload, deploy, promotion, Cloudflare API, D1, or traffic-changing action exists.

Updated package archive SHA-256:
`bc8b6bfb709f2957dc692ed907e1f4237a682837c9fb23bc95f297166c0f80b8`.

Updated shell helper SHA-256:
`5ca501e41175116873a0d73ccff290138a2465d15723d883dd610ccd4e9a3fee`.

The six safety tests pass, and local mock fixtures exercised both byte-equivalent and no-match classifications. These are static/mocked checks only; the real Wrangler build still must run from the owner's Termux clone with the historical Wrangler evidence.

## Version 76 verifier v3.0.2 — corrected Wrangler candidates

The v3.0.1 default Wrangler sweep (4.38.0–4.42.0) was incorrect for the December 2026 deployment window. Do not use that default range.

The owner's sanitized Termux npm logs show Wrangler 4.173.1 on 19–20 December and 4.176.2 at 23:46 UTC on 21 December. The active Version 76 deployment update occurred at 13:58:43 UTC on 21 December, so the 4.176.2 log is after the deployment and cannot identify its CLI.

Cloudflare's immutable release page shows Wrangler 4.176.1 was released at 12:00 UTC on 21 December, before the deployment, while 4.176.2 was released at 18:29 UTC, after it. See [Cloudflare Workers SDK releases](https://github.com/cloudflare/workers-sdk/releases). The corrected pre-deployment empirical set is:

`wrangler@4.173.1 wrangler@4.174.0 wrangler@4.175.0 wrangler@4.176.0 wrangler@4.176.1`.

Run 4.173.1 first because it is the only version observed in the owner-local npm logs before the deployment date. This is corroborating evidence, not proof that it was the deployment CLI. If it does not match, use the remaining four versions in a separately named report directory. A match proves only content-byte equivalence under that tested toolchain.

### Termux platform note

Cloudflare currently lists Wrangler support for macOS 13.5+, Windows 11, and Linux distributions that support glibc 2.35. Android Termux is not listed as a supported platform. See [Install/Update Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/). If Wrangler fails on Termux due to native binary, ELF, or glibc incompatibility, stop; do not install unofficial system-library replacements. A supported Linux runner may be used as a separate environment and must be recorded as such.

### v3.0.2 package hashes

- ZIP: `0e6c98eead7ef1c98f4ef34688c83b2f9e8800149aa28fda8aa5276d629f1a47`
- Script: `7fa89ddb7ba8ebe871cf81925f0aa09e6e95891a6b06f2311a7fefde2e623e24`
- Safety tests: 7/7 pass, including a release-window candidate-list regression test.

The owner's Termux preflight reports Node.js 24.24.0, npm 12.2.3, Git 2.98.0 and Python 3.14.11; all verifier commands are present, the bounded commit object exists locally, and the Worker compatibility date matches 2026-12-17. No Wrangler build has yet been run.

## Version 76 verifier v3.0.3 — npm 12 isolated-config correction

The owner ran verifier v3.0.2 on Termux. ZIP integrity, Node/npm/Git/Python versions, required commands, local source commit and compatibility date all passed. The script stopped at `npm ci` before Wrangler because npm 12.2.3 rejected the same `/dev/null` path being set as both user and global config:

`double-loading config "/dev/null" as "global", previously loaded as "user"`.

v3.0.3 fixes this by creating two separate empty files in its isolated temporary HOME:
- `npm-user.npmrc`
- `npm-global.npmrc`

It unsets inherited uppercase `NPM_CONFIG_USERCONFIG` / `NPM_CONFIG_GLOBALCONFIG` overrides and assigns the lowercase npm config variables to the distinct files.

v3.0.3 validation:
- Bash syntax: PASS.
- Python compile: PASS.
- Node safety tests: 8/8 PASS.
- npm config smoke test reports separate user/global config file paths: PASS.

Package hashes:
- ZIP: `dd1fbc05cfb6c815d6314570c219201f9c2be908453eb196655fd92f19bd479c`
- Script: `334693b5b9d11b37efc3e7044fc5fa83e74d1a8e108ba02a665105db92b3d12f`
- Tests: `d4cbfb39ac169ac029bc61f88be9077d87c92d3ea4ab8634a9838d201b42804b`
- README: `5d63cbf7b96ee145c2158f3a091052d619126f0f333de94d8b726afc6326240b`

The failed v3.0.2 attempt did not invoke Wrangler. The corrected 4.173.1 dry-run has not yet been run. The v3.0.3 helper still runs only `wrangler deploy --dry-run --outdir=...`; no upload or promotion operation is present.

## Historical Version 76 build-only matrix workflow

`.github/workflows/worker76-content-byte-rebuild.yml` is separate from the pinned-source **candidate upload** workflow documented earlier.

- Trigger: automatic on `pull_request` `opened` / `reopened` when this workflow/Actions allowlist is part of the PR, plus `workflow_dispatch` for deliberate reruns. The limited PR event types prevent documentation-only syncs from repeating the five-job matrix.
- Runner: `ubuntu-24.04`.
- Pinned source: `ecdc55d3c2518facca717e5d54ebba4df049f277`.
- Node.js: `22.23.5` (the historical snapshot's `.nvmrc`).
- Wrangler matrix: `4.173.1`, `4.174.0`, `4.175.0`, `4.176.0`, `4.176.1`.
- Build command: `wrangler deploy --dry-run --outdir=...` only.
- Compare the emitted unique `index.js` size/hash with the owner-supplied active Version 76 content reference: 179,146 bytes and SHA-256 `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.
- Each matrix job reports its Wrangler version, Node/npm versions, package-lock SHA-256, emitted bundle byte count/hash and result in the GitHub Actions Summary.

The workflow has read-only repository permissions and uses only full-SHA-pinned allowlisted Actions. It has no Cloudflare token or Cloudflare secret binding, removes common credential variables for npm/Wrangler, and isolates npm's user/global config. It has no Worker upload, deployment, promotion, D1, route, or traffic-changing command.

A matching result is only **artifact-byte equivalence under the GitHub-hosted Linux runner/toolchain**. It is not evidence that this was the exact historical Wrangler CLI or unique source commit used in the 2026-12-21 deployment. The workflow deliberately does not compare the Cloudflare ETag with a local SHA-256.


### First automated matrix result — 23 December 2026

Run [51462707554](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51462707554) completed successfully with all five Wrangler jobs successful.

- Source commit: `ecdc55d3c2518facca717e5d54ebba4df049f277`.
- Node/npm: `22.23.5 / 10.9.9`.
- package-lock SHA-256: `9f355d7493175a74717e370e7c1b2e6fc67a380f36e4a4f78e5d0b5b1390ffa1`.
- Expected served `index.js`: 179,146 bytes, SHA-256 `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.
- All five Wrangler versions (4.173.1–4.176.1) emitted 178,675 bytes with SHA-256 `f91dc025a4d4a771b778c7ec4ed49560321cfac9ce4d190eca60df762e96cba1`.
- Every build result is `NO_MATCH_INCONCLUSIVE`; all emitted bundles were identical across the five tested versions, but 471 bytes smaller than the supplied active Version 76 content.
- This does not prove the candidate source wrong because the historical host/toolchain, npm version, dependency state, dirty working tree and exact served-content canonicalization are not all known.
- No Cloudflare token, upload, deployment, promotion, D1 operation, route change or Production traffic action occurred.

## Authoritative active deployment evidence and version 115 — 24 December 2026

### Active Production routing (owner-provided API result)

The owner supplied the Worker deployment API result for `berkah-pos-licensing`:

- Active deployment ID: `75236d40-9252-4dd0-bb82-e626b66ad8c7`.
- Created: 2026-12-21 13:58:47 UTC.
- Strategy: `percentage`.
- Exactly one version entry: `d0d6c967-39ee-4806-a8aa-18a0a1eea7e7` at `100%`.

This is a single-version deployment; no percentage traffic split is configured in the supplied deployment response. Cloudflare documents that the `versions` array and per-version `percentage` define which versions actively receive traffic. See [Get Worker Deployment API](https://developers.cloudflare.com/api/workers/deployments/methods/get/) and [Workers Versions & Deployments](https://developers.cloudflare.com/workers/versions-and-deployments/).

### Runtime-content corroboration

The owner reports a current retrieval of the served script content:

- `index.js` size: 179,146 bytes.
- SHA-256: `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.
- Cloudflare Version 76 ETag: `18570de087160c524b6463cb15c5be46e8ad273f05ca024a426714bafbddadae`.

The content SHA-256 is distinct from the ETag. Combined with the single-Version-76/100% deployment response, the supplied evidence corroborates Version 76 as the currently served Worker code. This is owner-provided point-in-time evidence; refresh both routing and content evidence after any later deployment.

### Uploaded Version 115 is not the active deployment

The owner reports 115 total Worker versions. The latest uploaded version is `0105d1b6-39df-4542-9196-820983660d19`, created on 2026-12-23 at 23:36 UTC. Versions 77–115 are reported as uploaded but not promoted. Their presence in the version inventory is not evidence of Production traffic; the supplied deployment response still lists only Version 76 at 100%.

Do not promote Version 115 merely because it is the newest version. The owner reports no verified full source SHA for it.

### Android `/version.json` does not identify Worker version

The owner inspected the active bundle's handler. The route returns Android release metadata from `PRODUCTION_VERSION_CODE`, `PRODUCTION_VERSION_NAME`, `PRODUCTION_APK_URL`, `PRODUCTION_APK_SHA256`, and `PRODUCTION_RELEASE_NOTES`, exposed as `versionCode`, `versionName`, `apkUrl`, `sha256`, and `releaseNotes`.

Use this endpoint only as the Android APK release manifest. It does not return a Cloudflare Worker Version ID or deployment ID and is not evidence of Worker routing.

### Correct metadata strategy for future pinned releases

Do not use the suggested `wrangler deploy --annotation "workers/commit_sha=..."` example without a supported contract. The current official Wrangler command reference lists `--tag` and `--message` for `wrangler deploy`; it does not list a generic `--annotation` flag. The Version Upload command also documents `--tag` and `--message`. See [Wrangler Workers command reference](https://developers.cloudflare.com/workers/wrangler/commands/workers/).

The existing repository workflow is the supported audit path:
1. Build from a full, pinned Git source SHA.
2. Run tests and a Wrangler dry-run before upload.
3. Upload an undeployed candidate using `wrangler versions upload`.
4. Apply a unique tag tying the candidate to the source SHA/build ID, and a message containing the full source SHA, GitHub Actions run ID and run attempt.
5. Read back the Worker Version ID and ETag.
6. Save the exact source SHA, workflow SHA, build ID/URL, Worker Version ID, tag, message and ETag into the immutable JSON/Markdown release record.
7. Keep candidate upload separate from Production deployment/promotion.

The tag/message pair is explicit retrievable provenance metadata, not a claim that Wrangler set the native `workers/commit_sha` annotation. The current GA Create Worker Version schema documents `workers/message` and `workers/tag`; the current Wrangler CLI reference does not document `--annotation`. If native `workers/commit_sha` is required, implement it only against an API contract that explicitly supports the property and test the returned version metadata. Do not assume an undocumented CLI flag exists.

### Promotion boundary

Version promotion is a separate Production-changing operation. A candidate uploaded from a pinned SHA must first pass the release gates and receive explicit owner authorization for the target Version ID and traffic percentage. Do not promote Version 115 or another existing upload without its source mapping and a separate acceptance decision. No promotion was executed in the work recorded above.

## Active Version 76 confirmation after PR #132 Workers Build — 24 December 2026

The owner supplied a refreshed Cloudflare Active Deployments table after PR #132 merged.

For Worker `berkah-pos-licensing` it still reports:
- Active deployment ID: `75236d40-9252-4dd0-bb82-e626b66ad8c7`.
- Active Version ID: `d0d6c967-39ee-4806-a8aa-18a0a1eea7e7`.
- Traffic: exactly `100%`.
- Deployed at: 2026-12-21 13:58 UTC.

PR #132's automatic Workers Build produced build ID `df8829fb-0e0f-4c56-bab1-9d68f234fde3` and new Version ID `e2976290-5200-4539-867e-a2f0c4ffd8d8`. The refreshed Active Deployments table still lists Version 76 at 100%, not the new `e2976290…` version. The build check is [159049625532](https://github.com/berkah-pos/Berkahtigaputeri/runs/159049625532), and the build details are [available in Cloudflare](https://dash.cloudflare.com/151c6548f787c6ccb240876d2a747140/workers/services/view/berkah-pos-licensing/production/builds/df8829fb-0e0f-4c56-bab1-9d68f234fde3).

Thus the PR #132 integration build completed and created an undeployed version, while Version 76 remained the active 100% deployment in the supplied point-in-time snapshot. A successful Workers Build check is not proof of promotion.

The owner separately reports that the currently served `index.js` remains 179,146 bytes with SHA-256 `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`, matching the saved Version 76 content fingerprint. Cloudflare ETag `18570de…` is a separate value.

The latest pasted version/ETag table displays rows 91–96, while an earlier owner inventory reported 115 total uploaded versions and Version 115 `0105d1b6-39df-4542-9196-820983660d19`. Treat the six displayed rows as an excerpt, not a complete version inventory. The Active Deployments panel's “Total riwayat: 6 deployment” is a deployment-history count, not a Worker Version count.

**Promotion decision:** Version 76 remains active at 100% in the supplied current-state table. Do not promote `e2976290…`, Version 115, or any other candidate without a separate provenance/acceptance review and explicit owner authorization.

## Version 76 historical source SHA recovered through Cloudflare Builds API — 24 December 2026

The earlier conclusion that Version 76's exact source SHA was unrecoverable is superseded by the owner's version-scoped Cloudflare Builds API lookup.

Cloudflare's documented method is:
1. Read the active deployment's `versions[].version_id` and traffic percentage.
2. Query `GET /accounts/{account_id}/builds/builds?version_ids={version_id}`.
3. Read `build_uuid` and `build_trigger_metadata.commit_hash` from the response object keyed by that exact Version ID.

Official documentation:
- [Get builds by Worker version API](https://developers.cloudflare.com/api/builds/versions/methods/get/)
- [Builds API reference — find the commit for a deployed version](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/#find-the-commit-for-a-deployed-version)

### Recovered Version 76 mapping (owner-supplied API record)

| Field | Value |
|---|---|
| Worker Version ID | `d0d6c967-39ee-4806-a8aa-18a0a1eea7e7` |
| Cloudflare Build UUID | `7f66c054-cbfa-4a96-b0fd-257c84deef4c` |
| Exact Git source SHA | `ecdc55d3c2518facca717e5d54ebba4df049f277` |
| Repository / root | `berkah-pos/Berkahtigaputeri` / `/` |
| Branch / trigger | `main` / `push_event` |
| Author | `andisatriawancoderdev` |
| Commit message | `fix: bind Child 04 TEST acceptance to main and require D1 migration 0005 (#89)` |
| Build command | `npm ci --no-audit --no-fund` |
| Deploy command | `npx --yes wrangler@4.173.1 deploy --config worker/wrangler.toml` |
| Build window | 2026-12-21 13:58:22–13:58:51 UTC |

GitHub independently confirms that commit exists and records its timestamp as 2026-12-21 13:58:20 UTC:
[Commit ecdc55d3c2518facca717e5d54ebba4df049f277](https://github.com/berkah-pos/Berkahtigaputeri/commit/ecdc55d3c2518facca717e5d54ebba4df049f277).

Because the Cloudflare Build API result is keyed by the exact Version 76 ID, this is direct build-to-version provenance, not a timestamp guess. The previous "unrecoverable" statement is superseded. The raw Cloudflare JSON was owner-supplied and was not independently fetched by this assistant session; retain the export in the project evidence archive.

### Why the five-version dry-run did not match

The previous dry-run matrix generated the same 178,675-byte output across Wrangler 4.173.1–4.176.1, while the owner-supplied `content/v2` representation for Version 76 was 179,146 bytes. That mismatch remains a real observation about the tested build output, but it does not override the version-scoped Build API's source SHA mapping. The matrix used a `--dry-run --outdir` output path; Cloudflare's historical record contains the actual deploy command. Keep the prior result classified as no byte match under the tested dry-run representation, not as disproving source provenance.

### Version 116 candidate mapping

The owner reports the following association for the candidate created after PR #132:

- Version ID: `e2976290-5200-4539-867e-a2f0c4ffd8d8`.
- Cloudflare Build UUID: `df8829fb-0e0f-4c56-bab1-9d68f234fde3`.
- Git commit: `f58135f9063fc42132ebf8f4c404dea79842a02e`.
- ETag group: `5ea518ca…5711d1`, reported equal to Version 115 and earlier 79–116 versions.
- The latest supplied Active Deployments table continued to show Version 76 at 100%; Version 116 was not active in that snapshot.

The Version ID and Build UUID are separate identifiers. The ETag is a Cloudflare script fingerprint; it is not a Git source SHA or a local SHA-256.

### Promote Version 116 (explicit Production change; not executed)

Cloudflare documents `wrangler versions deploy` as the operation that creates a deployment and determines which Worker versions receive traffic. It supports percentage-based gradual deployments and a one-version 100% cutover. See [Wrangler versions deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/#versions-deploy).

First perform read-only preflight from the repository root:

```bash
cd "$HOME/Berkahtigaputeri"

npx --yes wrangler@4.173.1 versions view \
  e2976290-5200-4539-867e-a2f0c4ffd8d8 \
  --config worker/wrangler.toml --json

npx --yes wrangler@4.173.1 deployments list \
  --name berkah-pos-licensing \
  --config worker/wrangler.toml --json
```

Review Version 116's compatibility date/flags, Production D1 binding `DB` UUID `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c`, required variables/secrets by name/type, routes and cron triggers against the existing Worker contract. Do not copy or share secret values. Check operational acceptance gates before making a traffic change.

Safer staged promotion: send 10% to Version 116 while retaining 90% on Version 76:

```bash
npx --yes wrangler@4.173.1 versions deploy \
  d0d6c967-39ee-4806-a8aa-18a0a1eea7e7@90% \
  e2976290-5200-4539-867e-a2f0c4ffd8d8@10% \
  --config worker/wrangler.toml \
  --message "Canary v116; source_sha=f58135f9063fc42132ebf8f4c404dea79842a02e; build_id=df8829fb-0e0f-4c56-bab1-9d68f234fde3" \
  --yes
```

Only after the defined health and application acceptance checks pass should the owner decide whether to move to 100%.

Direct full cutover (replaces the current 100% Version 76 routing):

```bash
npx --yes wrangler@4.173.1 versions deploy \
  e2976290-5200-4539-867e-a2f0c4ffd8d8@100% \
  --config worker/wrangler.toml \
  --message "Promote v116; source_sha=f58135f9063fc42132ebf8f4c404dea79842a02e; build_id=df8829fb-0e0f-4c56-bab1-9d68f234fde3" \
  --yes
```

Rollback to the confirmed prior Version 76 if necessary:

```bash
npx --yes wrangler@4.173.1 versions deploy \
  d0d6c967-39ee-4806-a8aa-18a0a1eea7e7@100% \
  --config worker/wrangler.toml \
  --message "Rollback to confirmed prior Version 76" \
  --yes
```

After any traffic change, verify the result:

```bash
npx --yes wrangler@4.173.1 deployments list \
  --name berkah-pos-licensing \
  --config worker/wrangler.toml --json
```

Record the deployment ID, version IDs, percentages, timestamp, operator and deployment message in the release evidence. Promotion is not part of the pinned candidate upload workflow and requires separate explicit owner authorization.

### Current gate status

- Version 76 exact source SHA: **RECOVERED** by version-scoped Builds API mapping.
- Version 76 Build UUID: **RECOVERED**.
- Version 116 Build/Version/source mapping: **OWNER-SUPPLIED / RECORDED**.
- Version 116 active: **NO** in the latest supplied Active Deployments snapshot.
- Version 116 promotion: **NOT EXECUTED**.
- Version 76 remains the last confirmed Production deployment at 100% in the supplied snapshot.

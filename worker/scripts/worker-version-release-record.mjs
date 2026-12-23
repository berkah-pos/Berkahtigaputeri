import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_ID = /^[0-9a-f]{32}$/i;
const ETAG = /^[0-9a-f]{64}$/i;

export function parseUploadOutput(raw, workerName) {
  const rows = String(raw ?? "").trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const uploads = rows.filter((row) => row?.type === "version-upload");
  if (uploads.length !== 1) throw new Error("Expected exactly one Wrangler version-upload record.");
  const row = uploads[0];
  if (row.worker_name !== workerName || !UUID.test(row.version_id ?? "")) {
    throw new Error("Wrangler upload returned an unexpected Worker or invalid Version ID.");
  }
  return row;
}

async function getJson(fetchImpl, url, apiToken, label) {
  const response = await fetchImpl(url, {
    method: "GET",
    headers: {
      Authorization: "Bearer " + apiToken,
      Accept: "application/json",
    },
  });
  if (!response.ok) throw new Error(label + " returned HTTP " + response.status + ".");
  const payload = await response.json();
  if (payload?.success !== true || !payload?.result || typeof payload.result !== "object") {
    throw new Error(label + " did not return a successful version result.");
  }
  return payload.result;
}

export async function createRecord(input, fetchImpl = fetch) {
  const requiredSha = [input.sourceSha, input.workflowSha];
  if (requiredSha.some((value) => !SHA.test(value ?? ""))) {
    throw new Error("Both source and workflow SHA must be full lowercase Git SHAs.");
  }
  if (!/^\d+$/.test(String(input.buildId ?? ""))) {
    throw new Error("GitHub Actions run ID is required as build ID.");
  }
  if (!ACCOUNT_ID.test(input.accountId ?? "")) throw new Error("Cloudflare account ID must be 32 hexadecimal characters.");
  if (!input.apiToken || !input.workerName || !input.repository || !input.runUrl) {
    throw new Error("Cloudflare API token, Worker name, repository, and GitHub run URL are required.");
  }

  const uploaded = parseUploadOutput(input.uploadOutput, input.workerName);
  const encodedWorkerName = encodeURIComponent(input.workerName);
  const encodedVersionId = encodeURIComponent(uploaded.version_id);

  // Primary metadata read: current Generally Available Workers Version API.
  const gaEndpoint =
    "https://api.cloudflare.com/client/v4/accounts/" + input.accountId +
    "/workers/workers/" + encodedWorkerName + "/versions/" + encodedVersionId;
  const version = await getJson(fetchImpl, gaEndpoint, input.apiToken, "Cloudflare GA Worker Version API");
  if (version.id !== uploaded.version_id) {
    throw new Error("Cloudflare GA Worker Version API returned a different Version ID than Wrangler.");
  }
  const versionNumber = Number(version.number);
  if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) {
    throw new Error("Cloudflare GA Worker Version API did not return a valid version number.");
  }

  // The GA API schema currently documents version metadata and modules but not
  // resources.script.etag. Use the legacy Script Version API only for that
  // compatibility field. Both APIs must identify the same immutable version.
  const legacyEtagEndpoint =
    "https://api.cloudflare.com/client/v4/accounts/" + input.accountId +
    "/workers/scripts/" + encodedWorkerName + "/versions/" + encodedVersionId;
  const legacyVersion = await getJson(
    fetchImpl,
    legacyEtagEndpoint,
    input.apiToken,
    "Cloudflare legacy Script Version ETag compatibility read"
  );
  if (legacyVersion.id !== uploaded.version_id || Number(legacyVersion.number) !== versionNumber) {
    throw new Error("Cloudflare GA and legacy version metadata reads do not identify the same Version ID and number.");
  }
  const etag = legacyVersion.resources?.script?.etag;
  if (!ETAG.test(etag ?? "")) {
    throw new Error("Cloudflare legacy Script Version API did not return the expected 64-character script ETag.");
  }

  return {
    schema_version: 2,
    state: "UPLOADED_NOT_DEPLOYED",
    created_at_utc: new Date().toISOString(),
    source: { repository: input.repository, branch: "main", commit_sha: input.sourceSha },
    build: {
      provider: "github-actions",
      build_id: String(input.buildId),
      run_attempt: Number(input.runAttempt),
      workflow_sha: input.workflowSha,
      run_url: input.runUrl,
      cloudflare_workers_build_id: null,
    },
    cloudflare: {
      account_id: input.accountId,
      worker_name: input.workerName,
      worker_version_id: uploaded.version_id,
      worker_version_number: versionNumber,
      script_etag: etag.toLowerCase(),
      version_created_at_utc: version.created_on ?? legacyVersion.created_on ?? null,
      version_metadata_source: "Cloudflare GA Workers Version API",
      script_etag_source: "Cloudflare legacy Script Version API compatibility read (deprecated endpoint)",
      etag_algorithm: "Cloudflare API documents this field as hashed script content; the GA Version API schema does not specify a hash algorithm.",
    },
    deployment: { promoted: false, traffic_changed: false },
  };
}

export function renderMarkdown(record) {
  return [
    "# BERKAH POS Worker Version Candidate",
    "",
    "**State: " + record.state + "** — candidate only; not a Production deployment or approval to promote traffic.",
    "",
    "## Source and build",
    "- Worker source SHA: " + record.source.commit_sha,
    "- Workflow/orchestrator SHA: " + record.build.workflow_sha,
    "- GitHub Actions build ID (run ID): " + record.build.build_id + " (attempt " + record.build.run_attempt + ")",
    "- Run: " + record.build.run_url,
    "- Cloudflare Workers Build ID: not applicable; build provider is GitHub Actions, not Workers Builds.",
    "",
    "## Cloudflare artifact",
    "- Worker: " + record.cloudflare.worker_name,
    "- Worker Version ID: " + record.cloudflare.worker_version_id,
    "- Worker version number: " + record.cloudflare.worker_version_number,
    "- Script ETag: " + record.cloudflare.script_etag,
    "- Version metadata: " + record.cloudflare.version_metadata_source,
    "- ETag read-back: " + record.cloudflare.script_etag_source,
    "- ETag contract note: " + record.cloudflare.etag_algorithm,
    "",
    "## Deployment status",
    "- Promoted: **no**",
    "- Production traffic changed: **no**",
    "- No D1 migration, secret mutation, payment or email operation was performed.",
    "",
  ].join("\n");
}

async function main() {
  const env = process.env;
  const uploadOutput = await readFile(env.WRANGLER_OUTPUT_FILE_PATH, "utf8");
  const record = await createRecord({
    uploadOutput,
    workerName: env.CLOUDFLARE_WORKER_NAME,
    accountId: env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: env.CLOUDFLARE_API_TOKEN,
    sourceSha: env.SOURCE_SHA,
    workflowSha: env.GITHUB_SHA,
    buildId: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT,
    runUrl: env.GITHUB_RUN_URL,
    repository: env.GITHUB_REPOSITORY,
  });
  await writeFile("worker-release-record.json", JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
  await writeFile("worker-release-record.md", renderMarkdown(record), { mode: 0o600 });
  console.log(JSON.stringify({
    source_sha: record.source.commit_sha,
    workflow_sha: record.build.workflow_sha,
    build_id: record.build.build_id,
    worker_version_id: record.cloudflare.worker_version_id,
    script_etag: record.cloudflare.script_etag,
    promoted: false,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

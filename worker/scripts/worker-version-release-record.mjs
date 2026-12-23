import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

export async function createRecord(input, fetchImpl = fetch) {
  const requiredSha = [input.sourceSha, input.workflowSha];
  if (requiredSha.some((value) => !SHA.test(value ?? ""))) throw new Error("Both source and workflow SHA must be full lowercase Git SHAs.");
  if (!/^\d+$/.test(String(input.buildId ?? ""))) throw new Error("GitHub Actions run ID is required as build ID.");
  const uploaded = parseUploadOutput(input.uploadOutput, input.workerName);
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${input.accountId}/workers/scripts/${input.workerName}/versions/${uploaded.version_id}`;
  const response = await fetchImpl(endpoint, {
    headers: { Authorization: `Bearer ${input.apiToken}`, Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Cloudflare version metadata returned HTTP ${response.status}.`);
  const payload = await response.json();
  const version = payload?.result;
  const etag = version?.resources?.script?.etag ?? version?.script?.etag;
  if (payload?.success !== true || version?.id !== uploaded.version_id || !ETAG.test(etag ?? "")) {
    throw new Error("Cloudflare version metadata did not confirm the uploaded Version ID and SHA-256 script ETag.");
  }
  if (!Number.isSafeInteger(Number(version.number)) || Number(version.number) < 1) {
    throw new Error("Cloudflare version metadata has no valid version number.");
  }
  return {
    schema_version: 1,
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
      worker_version_number: Number(version.number),
      script_etag_sha256: etag.toLowerCase(),
      version_created_at_utc: version.created_on ?? null,
    },
    deployment: { promoted: false, traffic_changed: false },
  };
}

export function renderMarkdown(r) {
  return [
    "# BERKAH POS Worker Version Candidate",
    "",
    `**State: ${r.state}** — candidate only; not a Production deployment or approval to promote traffic.`,
    "",
    "## Source and build",
    `- Worker source SHA: \`${r.source.commit_sha}\``,
    `- Workflow/orchestrator SHA: \`${r.build.workflow_sha}\``,
    `- GitHub Actions build ID (run ID): \`${r.build.build_id}\` (attempt ${r.build.run_attempt})`,
    `- Run: ${r.build.run_url}`,
    "- Cloudflare Workers Build ID: not applicable; build provider is GitHub Actions, not Workers Builds.",
    "",
    "## Cloudflare artifact",
    `- Worker: \`${r.cloudflare.worker_name}\``,
    `- Worker Version ID: \`${r.cloudflare.worker_version_id}\``,
    `- Worker version number: ${r.cloudflare.worker_version_number}`,
    `- Script ETag SHA-256: \`${r.cloudflare.script_etag_sha256}\``,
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
  await writeFile("worker-release-record.json", `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  await writeFile("worker-release-record.md", renderMarkdown(record), { mode: 0o600 });
  console.log(JSON.stringify({ source_sha: record.source.commit_sha, workflow_sha: record.build.workflow_sha,
    build_id: record.build.build_id, worker_version_id: record.cloudflare.worker_version_id,
    script_etag_sha256: record.cloudflare.script_etag_sha256, promoted: false }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

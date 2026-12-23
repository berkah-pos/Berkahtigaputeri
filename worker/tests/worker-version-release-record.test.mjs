import test from "node:test";
import assert from "node:assert/strict";
import { createRecord, parseUploadOutput, renderMarkdown } from "../scripts/worker-version-release-record.mjs";

const worker = "berkah-pos-licensing";
const versionId = "3e4ab00d-0e1c-4e2b-9b1d-a100f5d9e3ab";
const sha = "6ee292613c165ee761507029e53a386938e4aeeb";
const etag = "a".repeat(64);
const uploadOutput = JSON.stringify({ type: "version-upload", worker_name: worker, version_id: versionId });
const base = { uploadOutput, workerName: worker, accountId: "151c6548f787c6ccb240876d2a747140",
  apiToken: "test-token", sourceSha: sha, workflowSha: sha, buildId: "1234567890", runAttempt: "1",
  runUrl: "https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/1234567890",
  repository: "berkah-pos/Berkahtigaputeri" };
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("parses one structured Wrangler version-upload record", () => {
  assert.equal(parseUploadOutput(uploadOutput, worker).version_id, versionId);
  assert.throws(() => parseUploadOutput("", worker), /exactly one/);
  assert.throws(() => parseUploadOutput(`${uploadOutput}\n${uploadOutput}`, worker), /exactly one/);
});

test("records source SHA, workflow SHA, build ID, Version ID and script ETag", async () => {
  let requested = "";
  const record = await createRecord(base, async (url, options) => {
    requested = String(url);
    assert.equal(options.headers.Authorization, `Bearer ${base.apiToken}`);
    return jsonResponse({ success: true, result: { id: versionId, number: 97, resources: { script: { etag } } } });
  });
  assert.match(requested, new RegExp(versionId));
  assert.equal(record.source.commit_sha, sha);
  assert.equal(record.build.workflow_sha, sha);
  assert.equal(record.build.build_id, "1234567890");
  assert.equal(record.cloudflare.worker_version_id, versionId);
  assert.equal(record.cloudflare.script_etag_sha256, etag);
  assert.equal(record.deployment.promoted, false);
  assert.match(renderMarkdown(record), /NOT_DEPLOYED/);
});

test("fails closed on missing SHA, API error, wrong version ID or invalid ETag", async () => {
  await assert.rejects(createRecord({ ...base, sourceSha: "bad" }), /Git SHAs/);
  await assert.rejects(createRecord(base, async () => jsonResponse({}, 403)), /HTTP 403/);
  await assert.rejects(createRecord(base, async () => jsonResponse({ success: true, result: { id: "00000000-0000-4000-8000-000000000000" } })), /did not confirm/);
  await assert.rejects(createRecord(base, async () => jsonResponse({ success: true, result: { id: versionId, number: 1, resources: { script: { etag: "short" } } } })), /did not confirm/);
});

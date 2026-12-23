import test from "node:test";
import assert from "node:assert/strict";
import { createRecord, parseUploadOutput, renderMarkdown } from "../scripts/worker-version-release-record.mjs";

const worker = "berkah-pos-licensing";
const versionId = "3e4ab00d-0e1c-4e2b-9b1d-a100f5d9e3ab";
const sha = "6ee292613c165ee761507029e53a386938e4aeeb";
const etag = "a".repeat(64);
const uploadOutput = JSON.stringify({ type: "version-upload", worker_name: worker, version_id: versionId });
const base = {
  uploadOutput,
  workerName: worker,
  accountId: "151c6548f787c6ccb240876d2a747140",
  apiToken: "test-token",
  sourceSha: sha,
  workflowSha: sha,
  buildId: "1234567890",
  runAttempt: "1",
  runUrl: "https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/1234567890",
  repository: "berkah-pos/Berkahtigaputeri",
};
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });

function successfulResponses() {
  return [
    jsonResponse({
      success: true,
      result: {
        id: versionId,
        number: 97,
        created_on: "2026-12-24T00:00:00.000Z",
        source: "wrangler",
        annotations: { "workers/tag": "gh-6ee292613c16-1234567890" },
      },
    }),
    jsonResponse({
      success: true,
      result: {
        id: versionId,
        number: 97,
        resources: { script: { etag } },
      },
    }),
  ];
}

test("parses one structured Wrangler version-upload record", () => {
  assert.equal(parseUploadOutput(uploadOutput, worker).version_id, versionId);
  assert.throws(() => parseUploadOutput("", worker), /exactly one/);
  assert.throws(() => parseUploadOutput(uploadOutput + "\n" + uploadOutput, worker), /exactly one/);
});

test("reads GA version metadata and legacy ETag, then binds both to one immutable Version ID", async () => {
  const requests = [];
  const replies = successfulResponses();
  const record = await createRecord(base, async (url, options) => {
    requests.push({ url: String(url), options });
    return replies.shift();
  });

  assert.equal(requests.length, 2);
  assert.equal(
    requests[0].url,
    "https://api.cloudflare.com/client/v4/accounts/" + base.accountId + "/workers/workers/" + worker + "/versions/" + versionId,
  );
  assert.equal(
    requests[1].url,
    "https://api.cloudflare.com/client/v4/accounts/" + base.accountId + "/workers/scripts/" + worker + "/versions/" + versionId,
  );
  for (const request of requests) {
    assert.equal(request.options.method, "GET");
    assert.equal(request.options.headers.Authorization, "Bearer " + base.apiToken);
  }

  assert.equal(record.state, "UPLOADED_NOT_DEPLOYED");
  assert.equal(record.source.commit_sha, sha);
  assert.equal(record.build.workflow_sha, sha);
  assert.equal(record.build.build_id, "1234567890");
  assert.equal(record.cloudflare.worker_version_id, versionId);
  assert.equal(record.cloudflare.worker_version_number, 97);
  assert.equal(record.cloudflare.script_etag, etag);
  assert.equal(record.cloudflare.version_metadata_source, "Cloudflare GA Workers Version API");
  assert.match(record.cloudflare.script_etag_source, /deprecated endpoint/);
  assert.equal(record.deployment.promoted, false);
  assert.equal(record.deployment.traffic_changed, false);

  const markdown = renderMarkdown(record);
  assert.match(markdown, /UPLOADED_NOT_DEPLOYED/);
  assert.match(markdown, new RegExp(versionId));
  assert.match(markdown, new RegExp(etag));
  assert.match(markdown, /GA Workers Version API/);
  assert.match(markdown, /deprecated endpoint/);
});

test("fails closed when GA metadata is invalid or does not match Wrangler", async () => {
  await assert.rejects(createRecord({ ...base, sourceSha: "bad" }), /Git SHAs/);
  await assert.rejects(createRecord(base, async () => jsonResponse({}, 403)), /HTTP 403/);
  await assert.rejects(
    createRecord(base, async () => jsonResponse({ success: true, result: { id: "00000000-0000-4000-8000-000000000000", number: 97 } })),
    /different Version ID/,
  );
  await assert.rejects(
    createRecord(base, async () => jsonResponse({ success: true, result: { id: versionId, number: 0 } })),
    /valid version number/,
  );
});

test("fails closed when legacy ETag read cannot be tied to the same GA version", async () => {
  const replies = successfulResponses();
  replies[1] = jsonResponse({}, 403);
  await assert.rejects(
    createRecord(base, async () => replies.shift()),
    /legacy Script Version ETag compatibility read returned HTTP 403/,
  );

  const mismatchedId = [
    successfulResponses()[0],
    jsonResponse({ success: true, result: { id: "00000000-0000-4000-8000-000000000000", number: 97, resources: { script: { etag } } } }),
  ];
  await assert.rejects(createRecord(base, async () => mismatchedId.shift()), /do not identify the same Version ID and number/);
});

test("fails closed on legacy version-number mismatch or missing/invalid ETag", async () => {
  const mismatchedNumber = [
    successfulResponses()[0],
    jsonResponse({ success: true, result: { id: versionId, number: 96, resources: { script: { etag } } } }),
  ];
  await assert.rejects(createRecord(base, async () => mismatchedNumber.shift()), /do not identify the same Version ID and number/);

  const badEtag = [
    successfulResponses()[0],
    jsonResponse({ success: true, result: { id: versionId, number: 97, resources: { script: { etag: "short" } } } }),
  ];
  await assert.rejects(createRecord(base, async () => badEtag.shift()), /64-character script ETag/);
});

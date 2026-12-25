import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readme = await readFile(new URL("../../README.md", import.meta.url), "utf8");
const validator = await readFile(new URL("../validate-site.mjs", import.meta.url), "utf8");

const currentAndroid = {
  commit: "d2a84b4dbf2f7a03c7ba5f3004c500add8844318",
  tree: "1a8582914c775bab7a6f7346f23d2d41c6d28dbf",
  workflowRun: "51701682544"
};

test("site validator pins the verified current Android main commit and tree", () => {
  assert.ok(validator.includes('commit: "' + currentAndroid.commit + '"'));
  assert.ok(validator.includes('tree: "' + currentAndroid.tree + '"'));
  assert.ok(readme.includes(currentAndroid.commit));
  assert.ok(readme.includes(currentAndroid.tree));
});

test("site validator and README point to the same current Android CI run", () => {
  assert.ok(validator.includes('"Android CI run `' + currentAndroid.workflowRun + '`"'));
  assert.ok(validator.includes("actions/runs/" + currentAndroid.workflowRun));
  assert.ok(readme.includes("Android CI run `" + currentAndroid.workflowRun + "`"));
  assert.ok(readme.includes("actions/runs/" + currentAndroid.workflowRun));
});

test("stale Android main pins are not used by the current validator snapshot", () => {
  assert.doesNotMatch(validator, /commit: "a2db57fbd80d4fc6ddf74f2e1a2d8a0c526694c8"/);
  assert.doesNotMatch(validator, /tree: "ccab43faeef15fec58f34b1094b04abdf8d63d8c"/);
  assert.doesNotMatch(validator, /actions\/runs\/51577702691/);
});

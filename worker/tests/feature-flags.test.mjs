import test from "node:test";
import assert from "node:assert/strict";
import {
  FEATURE_FLAG_REGISTRY,
  listFeatureFlags,
  resolveFeatureFlag
} from "../src/feature-flags.ts";

test("feature flag registry contains only code-owned shipped enforcement points", () => {
  assert.deepEqual(listFeatureFlags(), []);
  assert.deepEqual(Object.keys(FEATURE_FLAG_REGISTRY), []);
});

test("unknown feature flags fail closed and cannot be enabled by remote values", () => {
  assert.deepEqual(resolveFeatureFlag("unknown_remote_flag"), {
    key: "unknown_remote_flag",
    enabled: false,
    known: false,
    source: "UNKNOWN_FAIL_CLOSED"
  });
  assert.equal(resolveFeatureFlag("unknown_remote_flag", {
    unknown_remote_flag: true
  }).enabled, false);
});

test("trial_enabled remains a versioned business policy and is not a feature flag", () => {
  assert.equal(Object.hasOwn(FEATURE_FLAG_REGISTRY, "trial_enabled"), false);
  assert.equal(resolveFeatureFlag("trial_enabled", { trial_enabled: true }).enabled, false);
});

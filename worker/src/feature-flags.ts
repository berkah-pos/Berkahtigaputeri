export type FeatureFlagRiskClass = "LOW" | "MEDIUM" | "HIGH";
export type FeatureFlagScope = "GLOBAL";
export type FeatureFlagEffectiveRule = "IMMEDIATE" | "SCHEDULED";

export interface FeatureFlagDefinition {
  type: "boolean";
  defaultValue: boolean;
  riskClass: FeatureFlagRiskClass;
  scope: FeatureFlagScope;
  effectiveRule: FeatureFlagEffectiveRule;
  enforcementPoint: string;
}

/**
 * Empty by design: repository inspection found no shipped Worker-only code
 * path that is safe to expose as a remotely mutable feature flag.
 *
 * Commercial policy values such as trial_enabled remain in the versioned
 * LICENSING policy and are not reclassified as feature flags. Android POS
 * behavior is local-first and is never remotely toggled from this registry.
 */
export const FEATURE_FLAG_REGISTRY = Object.freeze({}) satisfies Record<string, FeatureFlagDefinition>;

export interface FeatureFlagResolution {
  key: string;
  enabled: boolean;
  known: boolean;
  source: "CODE_DEFAULT" | "UNKNOWN_FAIL_CLOSED";
}

export function resolveFeatureFlag(
  key: string,
  values: Readonly<Record<string, unknown>> = {}
): FeatureFlagResolution {
  const definition = FEATURE_FLAG_REGISTRY[key as keyof typeof FEATURE_FLAG_REGISTRY];
  if (!definition) {
    return { key, enabled: false, known: false, source: "UNKNOWN_FAIL_CLOSED" };
  }
  const value = values[key];
  if (typeof value !== "boolean") {
    return {
      key,
      enabled: definition.defaultValue,
      known: true,
      source: "CODE_DEFAULT"
    };
  }
  return { key, enabled: value, known: true, source: "CODE_DEFAULT" };
}

export function listFeatureFlags(): Array<{
  key: string;
  type: "boolean";
  default_value: boolean;
  risk_class: FeatureFlagRiskClass;
  scope: FeatureFlagScope;
  effective_rule: FeatureFlagEffectiveRule;
  enforcement_point: string;
}> {
  return Object.entries(FEATURE_FLAG_REGISTRY).map(([key, definition]) => ({
    key,
    type: definition.type,
    default_value: definition.defaultValue,
    risk_class: definition.riskClass,
    scope: definition.scope,
    effective_rule: definition.effectiveRule,
    enforcement_point: definition.enforcementPoint
  }));
}

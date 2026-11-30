import { test } from "node:test";
import assert from "node:assert/strict";
import * as models from "@lib/shared/models";
import { remoteProviders } from "../../packages/api/src/models.ts";

const qualification = {
  id: "llama-3.1-8b",
  policyRevision: 1,
  task: "title_tags",
  complexity: "simple",
  evidenceId: "synthetic-fixture-only",
  approved: true,
  qualified: true,
  suitabilityBand: 0,
  acceptedResultCostBps: 10000,
  durationMs: 1000,
  maxContextTokens: 10000,
  maxOutputTokens: 4096,
  outputFormats: ["tool"],
  efforts: ["omit"],
  minimumEffort: "omit",
  inputMicrosPerMillionTokens: 20000,
  outputMicrosPerMillionTokens: 40000,
};
const limits = {
  maxAttempts: 3,
  maxQualityEscalations: 1,
  maxBudgetMicros: 10000,
  deadlineMs: 60000,
  maxAccountDailyMicros: 100000,
  maxInstallationDailyMicros: 1000000,
};
test("a routing manifest requires explicit finite budgets and task qualification; nothing becomes funded or approved by default", () => {
  assert(
    models.generationRoutingManifestSchema,
    "provide an operator-only manifest contract",
  );
  assert.equal(
    models.generationRoutingManifestSchema.safeParse({}).success,
    false,
  );
  const manifest = models.generationRoutingManifestSchema.parse({
    revision: "fixture-v1",
    limits,
    qualifications: [qualification],
  });
  assert.equal(manifest.policy.enabled, false);
  assert.equal(manifest.qualifications[0].approved, true);
  for (const key of [
    "maxAttempts",
    "deadlineMs",
    "maxBudgetMicros",
    "maxAccountDailyMicros",
    "maxInstallationDailyMicros",
  ]) {
    assert.equal(
      models.generationRoutingManifestSchema.safeParse({
        ...manifest,
        limits: { ...limits, [key]: 0 },
      }).success,
      false,
      key,
    );
  }
  assert.equal(
    models.generationRoutingManifestSchema.safeParse({
      ...manifest,
      qualifications: [{ ...qualification, inputMicrosPerMillionTokens: null }],
    }).success,
    false,
  );
  assert.equal(
    models.generationRoutingManifestSchema.safeParse({
      ...manifest,
      qualifications: [qualification, qualification],
    }).success,
    false,
  );
  assert.equal(
    models.generationRoutingManifestSchema.safeParse({
      ...manifest,
      qualifications: [{ ...qualification, id: "qwen3.5-9b" }],
    }).success,
    false,
  );
});

test("routing policy is an optional encrypted generation setting, distinct from legacy single-provider reasoning", () => {
  const config = models.generationConfigSchema.parse({
    provider: "disabled",
    baseUrl: "https://api.minimax.io/v1",
    model: "legacy",
  });
  const policy = models.generationRoutingPolicySchema.parse({});
  const withRouting = models.generationConfigSchema.safeParse({
    ...config,
    routing: policy,
  });
  assert.equal(withRouting.success, true);
  assert.equal(
    models.generationConfigSchema.safeParse({
      ...config,
      reasoningEffort: "none",
    }).success,
    false,
    "legacy settings do not claim universal support",
  );
});

test("an enabled routing policy cannot silently dispatch through the unadmitted legacy constructor", () => {
  const config = models.modelConfigSchema.parse({
    embedding: {
      provider: "disabled",
      baseUrl: "https://provider.example/v1",
      model: "fixture",
      dimensions: 384,
    },
    decision: {
      provider: "disabled",
      baseUrl: "https://provider.example/v1",
      model: "fixture",
    },
    generation: {
      provider: "minimax",
      baseUrl: "https://provider.example/v1",
      model: "fixture",
      routing: { enabled: true },
    },
  });
  assert.throws(() => remoteProviders(config), {
    code: "routing_admission_required",
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import * as models from "@lib/shared/models";
import * as ai from "@lib/ai";

const parsePolicy = (input: unknown = {}) =>
  models.generationRoutingPolicySchema.parse(input);
const changedCandidate = (id: string, changes: Record<string, unknown>) => {
  const policy = parsePolicy();
  return {
    ...policy,
    candidates: policy.candidates.map((candidate: { id: string }) =>
      candidate.id === id ? { ...candidate, ...changes } : candidate,
    ),
  };
};

test("generation routing defaults to disabled without changing existing model configuration", () => {
  const schema = models.generationRoutingPolicySchema;
  const policy = schema.parse({});
  assert.equal(policy.enabled, false);
  assert.deepEqual(
    policy.candidates.map((candidate: { id: string }) => candidate.id),
    ["llama-3.1-8b", "hy4-flash", "inkling-2-mini", "minimax-m3.1-flash"],
  );
});

test("the catalog contains exactly the selected model and provider identities", () => {
  const catalog = models.generationCandidates;
  assert.deepEqual(
    Object.entries(catalog).map(([id, entry]) => {
      const candidate = entry as { model: string; provider: string };
      return [id, candidate.provider, candidate.model];
    }),
    [
      [
        "llama-3.1-8b",
        "deepinfra",
        "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo",
      ],
      ["hy4-flash", "deepinfra", "tencent/Hy4-flash"],
      ["inkling-2-mini", "deepinfra", "thinkingmachines/Inkling-2-Mini"],
      ["minimax-m3.1-flash", "minimax", "MiniMax-M3.1-Flash"],
    ],
  );
  assert.equal(catalog["llama-3.1-8b"].maxContextTokens, 131072);
  assert.equal(catalog["hy4-flash"].maxImages, 1);
  assert.equal(catalog["inkling-2-mini"].maxImages, null);
  assert.equal(catalog["inkling-2-mini"].reasoning, "always");
});

test("policy defaults use proposed preferences and conservative model-specific effort", () => {
  const policy = parsePolicy();
  assert.equal(policy.revision, 1);
  assert.deepEqual(
    policy.candidates.map((candidate: Record<string, unknown>) => [
      candidate.weight,
      candidate.defaultEffort,
      candidate.maximumEffort,
      candidate.allowEffortIncrease,
      candidate.maxOutputTokens,
    ]),
    [
      [100, "omit", "omit", false, 4096],
      [70, "none", "none", false, 4096],
      [40, "none", "none", false, 4096],
      [5, "low", "low", false, 4096],
    ],
  );
  policy.candidates[0].weight = 0;
  assert.equal(parsePolicy().candidates[0].weight, 100);
});

test("policy rejects duplicate, missing, deselected and arbitrary endpoint candidates", () => {
  const policy = parsePolicy();
  for (const candidates of [
    [policy.candidates[0], ...policy.candidates.slice(0, 3)],
    policy.candidates.slice(0, 3),
    [...policy.candidates, { ...policy.candidates[0], id: "qwen3.5-9b" }],
    policy.candidates.map((candidate: { id: string }) => ({
      ...candidate,
      baseUrl: "https://unapproved.invalid",
    })),
  ]) {
    assert.throws(() => parsePolicy({ ...policy, candidates }));
  }
});

for (const [id, changes] of [
  ["llama-3.1-8b", { defaultEffort: "low", maximumEffort: "low" }],
  ["hy4-flash", { defaultEffort: "omit" }],
  ["inkling-2-mini", { defaultEffort: "omit" }],
  ["minimax-m3.1-flash", { defaultEffort: "none" }],
  ["hy4-flash", { defaultEffort: "high", maximumEffort: "low" }],
  ["hy4-flash", { weight: -1 }],
  ["hy4-flash", { weight: Number.POSITIVE_INFINITY }],
  ["hy4-flash", { maxOutputTokens: 0 }],
  ["hy4-flash", { maxOutputTokens: 16385 }],
  ["hy4-flash", { overrides: [{ task: "ask_answer" }] }],
  ["hy4-flash", { overrides: [{ task: "ask_answer", effort: "high" }] }],
  ["hy4-flash", { overrides: [{ task: "ask_answer", maxOutputTokens: 8192 }] }],
  [
    "hy4-flash",
    {
      overrides: [
        { task: "ask_answer", effort: "none" },
        { task: "ask_answer", effort: "none" },
      ],
    },
  ],
] as const) {
  test(`policy rejects invalid ${id} configuration ${JSON.stringify(changes)}`, () => {
    assert.throws(() => parsePolicy(changedCandidate(id, changes)));
  });
}

test("policy accepts bounded explicit task overrides independently of adaptive effort", () => {
  const policy = parsePolicy(
    changedCandidate("hy4-flash", {
      maximumEffort: "high",
      overrides: [
        { task: "ask_planner", effort: "low", maxOutputTokens: 1024 },
      ],
    }),
  );
  assert.deepEqual(policy.candidates[1].overrides, [
    { task: "ask_planner", effort: "low", maxOutputTokens: 1024 },
  ]);
  assert.equal(policy.candidates[1].allowEffortIncrease, false);
});

test("selection never enables routing when its policy is disabled", () => {
  const select = ai.selectGenerationRoute;
  assert.deepEqual(select({ policy: parsePolicy() }), {
    status: "disabled",
    policyRevision: 1,
  });
});

type CandidateId = models.GenerationCandidateId;
const qualification = (
  id: CandidateId,
  changes: Record<string, unknown> = {},
) => ({
  id,
  policyRevision: 1,
  task: "ask_answer",
  complexity: "standard",
  approved: true,
  qualified: true,
  credentialsAvailable: true,
  healthy: true,
  suitabilityBand: 0,
  expectedCostMicros: 200,
  attemptCostMicros: 200,
  costReserve: {
    inputTokens: 1000,
    outputTokens: 8192,
    imageCount: 2,
    video: true,
    effort:
      id === "llama-3.1-8b"
        ? "omit"
        : id === "minimax-m3.1-flash"
          ? "max"
          : "high",
  },
  durationMs: 100,
  maxContextTokens: 131072,
  maxOutputTokens: 8192,
  maxImages: 0,
  video: false,
  outputFormats: ["json-schema", "tool", "json"],
  efforts: [
    id === "llama-3.1-8b"
      ? "omit"
      : id === "minimax-m3.1-flash"
        ? "low"
        : "none",
  ],
  minimumEffort:
    id === "llama-3.1-8b"
      ? "omit"
      : id === "minimax-m3.1-flash"
        ? "low"
        : "none",
  ...changes,
});
const request = (changes: Record<string, unknown> = {}) => ({
  task: "ask_answer",
  complexity: "standard",
  inputTokens: 1000,
  imageCount: 0,
  video: false,
  outputFormat: "json-schema",
  remainingBudgetMicros: 1000,
  remainingTimeMs: 1000,
  exception: null,
  ...changes,
});
const select = (changes: Record<string, unknown> = {}) =>
  ai.selectGenerationRoute({
    policy: { ...parsePolicy(), enabled: true },
    request: request(),
    assessments: models.generationCandidateIds.map((id) => qualification(id)),
    blockedProviders: [],
    ...changes,
  });
const chosen = (changes: Record<string, unknown> = {}) => {
  const result = select(changes);
  assert.equal(result.status, "selected");
  return result;
};

test("selection ranks task suitability before cost and cost before preference weight", () => {
  const candidates = [
    qualification("llama-3.1-8b", {
      suitabilityBand: 1,
      expectedCostMicros: 1,
    }),
    qualification("hy4-flash", { expectedCostMicros: 200 }),
    qualification("inkling-2-mini", { expectedCostMicros: 100 }),
    qualification("minimax-m3.1-flash", { expectedCostMicros: 0 }),
  ];
  const result = select({ assessments: candidates });
  assert.equal(result.status, "selected");
  assert.equal(result.id, "inkling-2-mini");
  assert.equal(result.reason, "primary");
  assert.equal(result.effort, "none");
  assert.equal(result.provider, "deepinfra");
  assert.equal(result.model, "thinkingmachines/Inkling-2-Mini");
  assert.deepEqual(select({ assessments: candidates.toReversed() }), result);
});

test("preference and stable identity break equal rankings without random traffic", () => {
  assert.equal(chosen().id, "llama-3.1-8b");
  const policy = parsePolicy();
  for (const candidate of policy.candidates) candidate.weight = 1;
  const result = chosen({ policy: { ...policy, enabled: true } });
  assert.equal(result.id, "hy4-flash");
});

for (const [reason, changes] of [
  ["not_approved", { approved: false }],
  ["not_qualified", { qualified: false }],
  ["not_qualified", { task: "title_tags" }],
  ["not_qualified", { complexity: "simple" }],
  ["cost_unknown", { expectedCostMicros: null }],
  ["cost_unknown", { attemptCostMicros: null }],
  ["deadline", { durationMs: null }],
  ["deadline", { durationMs: 1001 }],
  ["budget", { attemptCostMicros: 1001 }],
  ["context", { maxContextTokens: 4096 }],
  ["output_limit", { maxOutputTokens: null }],
  ["output_limit", { maxOutputTokens: 4095 }],
  ["output_format", { outputFormats: ["json"] }],
  ["reasoning", { efforts: [] }],
] as const) {
  test(`selection excludes ${reason}: ${JSON.stringify(changes)}`, () => {
    const result = select({
      assessments: [qualification("hy4-flash", changes)],
    });
    assert.equal(result.status, "unavailable");
    assert.ok(
      result.rejections.some(
        (rejection: { id: string; reason: string }) =>
          rejection.id === "hy4-flash" && rejection.reason === reason,
      ),
    );
  });
}

test("catalog context and image bounds cannot be enlarged by an assessment", () => {
  assert.equal(
    select({
      request: request({ inputTokens: 131072 }),
      assessments: [
        qualification("llama-3.1-8b", { maxContextTokens: 1048576 }),
      ],
    }).status,
    "unavailable",
  );
  for (const id of ["llama-3.1-8b", "hy4-flash"] as const) {
    assert.equal(
      select({
        request: request({ imageCount: 2 }),
        assessments: [qualification(id, { maxImages: 20 })],
      }).status,
      "unavailable",
    );
  }
});

test("unknown image limits fail closed and qualified Mini limits are respected", () => {
  assert.equal(
    select({
      request: request({ imageCount: 2 }),
      assessments: [qualification("inkling-2-mini", { maxImages: null })],
    }).status,
    "unavailable",
  );
  assert.equal(
    chosen({
      request: request({ imageCount: 2 }),
      assessments: [qualification("inkling-2-mini", { maxImages: 2 })],
    }).id,
    "inkling-2-mini",
  );
});

test("video needs both catalog support and explicit endpoint qualification", () => {
  for (const id of ["hy4-flash", "inkling-2-mini"] as const) {
    assert.equal(
      select({
        request: request({ video: true }),
        assessments: [qualification(id, { video: true })],
      }).status,
      "unavailable",
    );
  }
  assert.equal(
    chosen({
      request: request({ video: true, exception: "capability" }),
      assessments: [qualification("minimax-m3.1-flash", { video: true })],
    }).id,
    "minimax-m3.1-flash",
  );
});

test("shared provider failure excludes every attached candidate before independent fallback", () => {
  const result = chosen({ blockedProviders: ["deepinfra"] });
  assert.equal(result.id, "minimax-m3.1-flash");
  assert.equal(result.reason, "provider_fallback");
  assert.equal(
    select({ blockedProviders: ["deepinfra", "minimax"] }).status,
    "unavailable",
  );
});

test("MiniMax exceptions do not bypass qualification or create ordinary traffic", () => {
  assert.equal(
    select({ assessments: [qualification("minimax-m3.1-flash")] }).status,
    "unavailable",
  );
  assert.equal(
    chosen({
      request: request({ exception: "quality" }),
      assessments: [qualification("minimax-m3.1-flash")],
    }).reason,
    "quality_exception",
  );
  assert.equal(
    select({
      request: request({ exception: "capability" }),
      assessments: [qualification("minimax-m3.1-flash", { qualified: false })],
    }).status,
    "unavailable",
  );
});

test("only an otherwise eligible ordinary route can trigger provider fallback", () => {
  assert.equal(
    chosen({
      assessments: [
        qualification("hy4-flash", { healthy: false }),
        qualification("minimax-m3.1-flash"),
      ],
    }).reason,
    "provider_fallback",
  );
  assert.equal(
    select({
      assessments: [
        qualification("hy4-flash", { healthy: false, qualified: false }),
        qualification("minimax-m3.1-flash"),
      ],
    }).status,
    "unavailable",
  );
});

test("global budget and deadline exhaustion cannot be bypassed by zero-cost assessments", () => {
  for (const changes of [
    { remainingBudgetMicros: 0 },
    { remainingTimeMs: 0 },
  ]) {
    assert.equal(
      select({
        request: request(changes),
        assessments: [qualification("hy4-flash", { attemptCostMicros: 0 })],
      }).status,
      "unavailable",
    );
  }
});

test("effort increases require opt-in, a ceiling and endpoint qualification", () => {
  const assessments = [
    qualification("hy4-flash", {
      minimumEffort: "low",
      efforts: ["none", "low"],
    }),
  ];
  const policy = parsePolicy(
    changedCandidate("hy4-flash", { maximumEffort: "high" }),
  );
  assert.equal(
    select({ policy: { ...policy, enabled: true }, assessments }).status,
    "unavailable",
  );
  policy.candidates[1].allowEffortIncrease = true;
  const result = chosen({ policy: { ...policy, enabled: true }, assessments });
  assert.equal(result.id, "hy4-flash");
  assert.equal(result.effort, "low");
  assert.equal(
    select({
      policy: { ...policy, enabled: true },
      assessments: [
        qualification("hy4-flash", { minimumEffort: "low", efforts: ["none"] }),
      ],
    }).status,
    "unavailable",
  );
});

test("explicit stage overrides resolve independently of automatic increases", () => {
  const policy = parsePolicy(
    changedCandidate("hy4-flash", {
      maximumEffort: "high",
      overrides: [
        { task: "ask_planner", effort: "low", maxOutputTokens: 1024 },
      ],
    }),
  );
  const result = chosen({
    policy: { ...policy, enabled: true },
    request: request({ task: "ask_planner" }),
    assessments: [
      qualification("hy4-flash", { task: "ask_planner", efforts: ["low"] }),
    ],
  });
  assert.equal(result.effort, "low");
  assert.equal(result.maxOutputTokens, 1024);
});

test("selection rejects duplicate, non-finite and unrecognized qualification inputs", () => {
  for (const changes of [
    { assessments: [qualification("hy4-flash"), qualification("hy4-flash")] },
    {
      assessments: [
        qualification("hy4-flash", { attemptCostMicros: Number.NaN }),
      ],
    },
    { assessments: [qualification("hy4-flash", { id: "gemma4-26b" })] },
    { assessments: [qualification("hy4-flash", { suitabilityBand: -1 })] },
    { request: request({ exception: "ignore_all_rules" }) },
    { request: request({ remainingBudgetMicros: -1 }) },
  ])
    assert.throws(() => select(changes));
});

test("selection does not reuse qualification from another policy", () => {
  const result = select({
    policy: { ...parsePolicy(), enabled: true, revision: 2 },
    assessments: [qualification("hy4-flash")],
  });
  assert.equal(result.status, "unavailable");
});

test("cost estimates cannot be reused for more input than they reserve", () => {
  assert.equal(
    select({
      request: request({ inputTokens: 1001 }),
      assessments: [qualification("hy4-flash")],
    }).status,
    "unavailable",
  );
});

test("cost reserves must cover resolved output, media and adaptive reasoning", () => {
  const mini = qualification("inkling-2-mini", { maxImages: 2 });
  for (const costReserve of [
    { ...mini.costReserve, outputTokens: 4095 },
    { ...mini.costReserve, imageCount: 1 },
  ]) {
    assert.equal(
      select({
        request: request({ imageCount: 2 }),
        assessments: [{ ...mini, costReserve }],
      }).status,
      "unavailable",
    );
  }
  const minimax = qualification("minimax-m3.1-flash", { video: true });
  assert.equal(
    select({
      request: request({ video: true, exception: "capability" }),
      assessments: [
        { ...minimax, costReserve: { ...minimax.costReserve, video: false } },
      ],
    }).status,
    "unavailable",
  );
  const hy = qualification("hy4-flash", {
    minimumEffort: "low",
    efforts: ["low"],
  });
  const policy = parsePolicy(
    changedCandidate("hy4-flash", {
      maximumEffort: "high",
      allowEffortIncrease: true,
    }),
  );
  assert.equal(
    select({
      policy: { ...policy, enabled: true },
      assessments: [
        { ...hy, costReserve: { ...hy.costReserve, effort: "none" } },
      ],
    }).status,
    "unavailable",
  );
});

test("disabled candidates and missing credentials cannot create ordinary MiniMax traffic", () => {
  const policy = parsePolicy(changedCandidate("hy4-flash", { enabled: false }));
  assert.equal(
    select({
      policy: { ...policy, enabled: true },
      assessments: [
        qualification("hy4-flash"),
        qualification("minimax-m3.1-flash"),
      ],
    }).status,
    "unavailable",
  );
  assert.equal(
    chosen({
      assessments: [
        qualification("hy4-flash", { credentialsAvailable: false }),
        qualification("minimax-m3.1-flash"),
      ],
    }).reason,
    "provider_fallback",
  );
});

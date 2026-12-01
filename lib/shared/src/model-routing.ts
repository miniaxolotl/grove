import { z } from "zod";
import { askEffortSchema, type AskEffort } from "./ask-effort.ts";

export const generationCandidateIds = [
  "llama-3.1-8b",
  "hy4-flash",
  "inkling-2-mini",
  "minimax-m3.1-flash",
] as const;
export const generationCandidateIdSchema = z.enum(generationCandidateIds);
export type GenerationCandidateId = z.infer<typeof generationCandidateIdSchema>;
export const generationTaskSchema = z.enum([
  "title_tags",
  "summary",
  "ask_planner",
  "ask_answer",
  "document_organization",
  "write_preview",
  "relationship_judgment",
  "assistance_actions",
  "assistance_filing",
  "assistance_cleanup",
  "assistance_digest",
]);
export const routingEffortSchema = z.enum([
  "omit",
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
export type RoutingEffort = z.infer<typeof routingEffortSchema>;
export const routingEffortOrder: Record<RoutingEffort, number> = {
  omit: 0,
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
};

type Candidate = {
  provider: "deepinfra" | "minimax";
  model: string;
  maxContextTokens: number;
  maxImages: number | null;
  video: boolean;
  reasoning: "unsupported" | "optional" | "always";
  effortVocabulary: readonly RoutingEffort[];
};
// Catalog bounds are not endpoint qualification, funded capacity or task quality.
// Null image limits remain unknown; a selector must not interpret them as unlimited.
export const generationCandidates = {
  "llama-3.1-8b": {
    provider: "deepinfra",
    model: "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo",
    maxContextTokens: 131072,
    maxImages: 0,
    video: false,
    reasoning: "unsupported",
    effortVocabulary: ["omit"],
  },
  "hy4-flash": {
    provider: "deepinfra",
    model: "tencent/Hy4-flash",
    maxContextTokens: 1048576,
    maxImages: 1,
    video: false,
    reasoning: "optional",
    effortVocabulary: ["none", "low", "medium", "high"],
  },
  "inkling-2-mini": {
    provider: "deepinfra",
    model: "thinkingmachines/Inkling-2-Mini",
    maxContextTokens: 1048576,
    maxImages: null,
    video: false,
    reasoning: "always",
    effortVocabulary: ["none", "low", "medium", "high"],
  },
  "minimax-m3.1-flash": {
    provider: "minimax",
    model: "MiniMax-M3.1-Flash",
    maxContextTokens: 1000000,
    maxImages: null,
    video: true,
    reasoning: "always",
    effortVocabulary: ["low", "medium", "high", "xhigh", "max"],
  },
} as const satisfies Record<GenerationCandidateId, Candidate>;

const outputTokens = z.number().int().min(256).max(16384);
const taskOverrideSchema = z
  .object({
    task: generationTaskSchema,
    effort: routingEffortSchema.optional(),
    maxOutputTokens: outputTokens.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.effort !== undefined || value.maxOutputTokens !== undefined,
    "Specify an effort or output limit",
  );
const candidateSettingsSchema = z
  .object({
    id: generationCandidateIdSchema,
    enabled: z.boolean().default(true),
    weight: z.number().int().min(0).max(1000),
    defaultEffort: routingEffortSchema,
    maximumEffort: routingEffortSchema,
    allowEffortIncrease: z.boolean().default(false),
    maxOutputTokens: outputTokens.default(4096),
    overrides: z
      .array(taskOverrideSchema)
      .max(generationTaskSchema.options.length)
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const vocabulary: readonly string[] =
      generationCandidates[value.id].effortVocabulary;
    const effort = (level: RoutingEffort, path: (string | number)[]) => {
      if (
        !vocabulary.includes(level) ||
        routingEffortOrder[level] > routingEffortOrder[value.maximumEffort]
      )
        ctx.addIssue({
          code: "custom",
          path,
          message: "Use a model effort within its configured ceiling",
        });
    };
    effort(value.maximumEffort, ["maximumEffort"]);
    effort(value.defaultEffort, ["defaultEffort"]);
    const tasks = new Set<string>();
    value.overrides.forEach((override, index) => {
      if (tasks.has(override.task))
        ctx.addIssue({
          code: "custom",
          path: ["overrides", index, "task"],
          message: "Configure each task once",
        });
      tasks.add(override.task);
      if (override.effort !== undefined)
        effort(override.effort, ["overrides", index, "effort"]);
      if (
        override.maxOutputTokens !== undefined &&
        override.maxOutputTokens > value.maxOutputTokens
      )
        ctx.addIssue({
          code: "custom",
          path: ["overrides", index, "maxOutputTokens"],
          message: "Task output exceeds the model output ceiling",
        });
    });
  });

export const generationRoutingPolicySchema = z
  .object({
    enabled: z.boolean().default(false),
    revision: z.number().int().positive().default(1),
    candidates: z
      .array(candidateSettingsSchema)
      .length(4)
      .refine(
        (values) => new Set(values.map((value) => value.id)).size === 4,
        "Configure each selected model exactly once",
      )
      .default(() =>
        generationCandidateIds.map(
          (id, index): z.infer<typeof candidateSettingsSchema> => ({
            id,
            enabled: true,
            weight: [100, 70, 40, 5][index],
            defaultEffort:
              id === "llama-3.1-8b"
                ? "omit"
                : id === "minimax-m3.1-flash"
                  ? "low"
                  : "none",
            maximumEffort:
              id === "llama-3.1-8b"
                ? "omit"
                : id === "minimax-m3.1-flash"
                  ? "low"
                  : "none",
            allowEffortIncrease: false,
            maxOutputTokens: 4096,
            overrides: [],
          }),
        ),
      ),
  })
  .strict();
export type GenerationRoutingPolicy = z.infer<
  typeof generationRoutingPolicySchema
>;

const micros = z.number().int().min(1).max(1000000000000);
export const routingBoundsSchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(4),
    maxQualityEscalations: z.number().int().min(0).max(1),
    maxBudgetMicros: micros.max(1000000000),
    maxAccountDailyMicros: micros,
    maxInstallationDailyMicros: micros,
    deadlineMs: z.number().int().min(100).max(180000),
  })
  .strict();
export const generationQualificationSchema = z
  .object({
    id: generationCandidateIdSchema,
    policyRevision: z.number().int().positive(),
    task: generationTaskSchema,
    complexity: z.enum(["simple", "standard", "complex"]),
    evidenceId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/),
    approved: z.boolean(),
    qualified: z.boolean(),
    suitabilityBand: z.number().int().min(0).max(100),
    acceptedResultCostBps: z.number().int().min(10000).max(1000000),
    durationMs: z.number().int().min(1).max(180000),
    maxContextTokens: z.number().int().min(256).max(1048576),
    maxOutputTokens: outputTokens,
    outputFormats: z
      .array(z.enum(["tool", "json-schema", "json"]))
      .min(1)
      .max(3),
    efforts: z.array(routingEffortSchema).min(1).max(7),
    minimumEffort: routingEffortSchema,
    inputMicrosPerMillionTokens: micros.max(1000000000),
    outputMicrosPerMillionTokens: micros.max(1000000000),
  })
  .strict();
export const routingWorkerBoundsSchema = routingBoundsSchema.extend({
  maxAttempts: z.number().int().min(1).max(4096),
  deadlineMs: z.number().int().min(100).max(86400000),
});
export const routingOperationKindSchema = z.enum([
  "interactive",
  "notebook_summary",
  "assistance",
]);
/** Operator evidence, not an agent/client argument. No credentials or private fixtures. */
export const generationRoutingManifestSchema = z
  .object({
    revision: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/),
    policy: generationRoutingPolicySchema.default(() =>
      generationRoutingPolicySchema.parse({}),
    ),
    limits: routingBoundsSchema,
    workerLimits: z
      .object({
        notebook_summary: routingWorkerBoundsSchema.optional(),
        assistance: routingWorkerBoundsSchema.optional(),
      })
      .strict()
      .optional(),
    outputFormat: z.enum(["tool", "json-schema", "json"]).default("tool"),
    revokedPolicyRevisions: z
      .array(z.number().int().positive())
      .max(100)
      .default([]),
    qualifications: z
      .array(generationQualificationSchema)
      .max(132)
      .refine(
        (values) =>
          new Set(
            values.map((value) =>
              [
                value.id,
                value.task,
                value.complexity,
                value.policyRevision,
              ].join(":"),
            ),
          ).size === values.length,
        "Qualify each task, difficulty and policy combination once",
      ),
  })
  .strict();
export type GenerationRoutingManifest = z.infer<
  typeof generationRoutingManifestSchema
>;
export const generationRoutingContextSchema = z
  .object({
    accountId: z.uuid(),
    operationId: z.string().min(1).max(512),
    operationKind: routingOperationKindSchema.default("interactive"),
    stageKey: z
      .string()
      .regex(/^[a-zA-Z0-9:_-]{1,128}$/)
      .default("default"),
    task: generationTaskSchema,
    complexity: z.enum(["simple", "standard", "complex"]),
    effort: askEffortSchema.optional(),
  })
  .strict();
export type GenerationRoutingContext = z.input<
  typeof generationRoutingContextSchema
>;

/** Choose only admitted capabilities; a question cannot widen server policy. */
export function resolveAskEffort(
  settings: GenerationRoutingPolicy["candidates"][number],
  task: z.infer<typeof generationTaskSchema>,
  qualification: {
    efforts: readonly RoutingEffort[];
    minimumEffort: RoutingEffort;
  },
  choice?: AskEffort,
): RoutingEffort | null {
  const configured =
    settings.overrides.find((entry) => entry.task === task)?.effort ??
    settings.defaultEffort;
  const minimum = routingEffortOrder[qualification.minimumEffort];
  const ceiling = Math.min(
    routingEffortOrder[settings.maximumEffort],
    settings.allowEffortIncrease ? Infinity : routingEffortOrder[configured],
  );
  const allowed = generationCandidates[settings.id].effortVocabulary.filter(
    (effort) =>
      qualification.efforts.includes(effort) &&
      routingEffortOrder[effort] >= minimum &&
      routingEffortOrder[effort] <= ceiling,
  );
  if (choice === "quick") return allowed[0] ?? null;
  if (choice === "thorough") return allowed.at(-1) ?? null;
  const effort =
    routingEffortOrder[configured] < minimum && settings.allowEffortIncrease
      ? qualification.minimumEffort
      : configured;
  return allowed.includes(effort) ? effort : null;
}

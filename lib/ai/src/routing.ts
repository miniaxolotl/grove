import { z } from "zod";
import {
  generationCandidateIdSchema,
  generationCandidates,
  generationCandidateIds,
  generationRoutingPolicySchema,
  generationTaskSchema,
  routingEffortOrder,
  routingEffortSchema,
  type GenerationCandidateId,
  type GenerationRoutingPolicy,
  type RoutingEffort,
} from "@lib/shared/models";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const complexity = z.enum(["simple", "standard", "complex"]);
const outputFormat = z.enum(["tool", "json-schema", "json"]);
const requestSchema = z
  .object({
    task: generationTaskSchema,
    complexity,
    inputTokens: count,
    imageCount: count,
    video: z.boolean(),
    outputFormat,
    remainingBudgetMicros: count,
    remainingTimeMs: count,
    exception: z.enum(["quality", "capability"]).nullable(),
  })
  .strict();
const assessmentSchema = z
  .object({
    id: generationCandidateIdSchema,
    policyRevision: z.number().int().positive(),
    task: generationTaskSchema,
    complexity,
    approved: z.boolean(),
    qualified: z.boolean(),
    credentialsAvailable: z.boolean(),
    healthy: z.boolean(),
    suitabilityBand: count,
    expectedCostMicros: count.nullable(),
    attemptCostMicros: count.nullable(),
    costReserve: z
      .object({
        inputTokens: count,
        outputTokens: count,
        imageCount: count,
        video: z.boolean(),
        effort: routingEffortSchema,
      })
      .strict(),
    durationMs: count.nullable(),
    maxContextTokens: count.nullable(),
    maxOutputTokens: count.nullable(),
    maxImages: count.nullable(),
    video: z.boolean(),
    outputFormats: z.array(outputFormat).max(3),
    efforts: z.array(routingEffortSchema).max(7),
    minimumEffort: routingEffortSchema,
  })
  .strict();
const inputSchema = z
  .object({
    policy: generationRoutingPolicySchema,
    request: requestSchema.optional(),
    assessments: z
      .array(assessmentSchema)
      .max(4)
      .refine(
        (values) =>
          new Set(values.map((value) => value.id)).size === values.length,
        "Provide each candidate assessment once",
      )
      .default([]),
    blockedProviders: z
      .array(z.enum(["deepinfra", "minimax"]))
      .max(2)
      .default([]),
  })
  .strict();

export type GenerationRouteAssessment = z.infer<typeof assessmentSchema>;
export type GenerationRouteRequest = z.infer<typeof requestSchema>;
type RejectionReason =
  | "disabled"
  | "not_approved"
  | "not_qualified"
  | "cost_unknown"
  | "deadline"
  | "budget"
  | "context"
  | "output_limit"
  | "modality"
  | "output_format"
  | "reasoning"
  | "estimate_mismatch"
  | "provider_unavailable"
  | "credentials_unavailable"
  | "health_unavailable"
  | "exception_required";
type Rejection = { id: GenerationCandidateId; reason: RejectionReason };
type Settings = GenerationRoutingPolicy["candidates"][number];
type Eligible = {
  settings: Settings;
  assessment: GenerationRouteAssessment;
  effort: RoutingEffort;
  maxOutputTokens: number;
};
export type GenerationRouteSelection =
  | { status: "disabled"; policyRevision: number }
  | { status: "unavailable"; policyRevision: number; rejections: Rejection[] }
  | {
      status: "selected";
      policyRevision: number;
      id: GenerationCandidateId;
      provider: "deepinfra" | "minimax";
      model: string;
      effort: RoutingEffort;
      maxOutputTokens: number;
      reason:
        | "primary"
        | "quality_exception"
        | "capability_exception"
        | "provider_fallback";
      rejections: Rejection[];
    };

/** Pure planning over trusted server snapshots; never accept these assessments from an agent/client.
 * This does not reserve spending, authorize effects, dispatch inference or implement a circuit breaker.
 */
export function selectGenerationRoute(
  input: unknown,
): GenerationRouteSelection {
  const parsed = inputSchema.parse(input);
  const { policy, request, assessments, blockedProviders } = parsed;
  const policyRevision = policy.revision;
  if (!policy.enabled) return { status: "disabled", policyRevision };
  const task = requestSchema.parse(request);
  const rejections: Rejection[] = [];
  const eligible: Eligible[] = [];
  const reject = (id: GenerationCandidateId, reason: RejectionReason) => {
    rejections.push({ id, reason });
  };
  for (const id of generationCandidateIds) {
    const settings = policy.candidates.find((value) => value.id === id)!;
    const candidate = generationCandidates[id];
    const assessment = assessments.find((value) => value.id === id);
    if (!settings.enabled) {
      reject(id, "disabled");
      continue;
    }
    if (!assessment) {
      reject(id, "not_qualified");
      continue;
    }
    if (!assessment.approved) {
      reject(id, "not_approved");
      continue;
    }
    if (
      !assessment.qualified ||
      assessment.policyRevision !== policyRevision ||
      assessment.task !== task.task ||
      assessment.complexity !== task.complexity
    ) {
      reject(id, "not_qualified");
      continue;
    }
    if (
      assessment.expectedCostMicros === null ||
      assessment.attemptCostMicros === null
    ) {
      reject(id, "cost_unknown");
      continue;
    }
    if (
      !task.remainingBudgetMicros ||
      assessment.attemptCostMicros > task.remainingBudgetMicros
    ) {
      reject(id, "budget");
      continue;
    }
    if (
      !task.remainingTimeMs ||
      assessment.durationMs === null ||
      assessment.durationMs > task.remainingTimeMs
    ) {
      reject(id, "deadline");
      continue;
    }
    const override = settings.overrides.find(
      (value) => value.task === task.task,
    );
    const maxOutputTokens =
      override?.maxOutputTokens ?? settings.maxOutputTokens;
    if (
      assessment.maxOutputTokens === null ||
      maxOutputTokens > assessment.maxOutputTokens
    ) {
      reject(id, "output_limit");
      continue;
    }
    if (
      assessment.maxContextTokens === null ||
      task.inputTokens >
        Math.min(candidate.maxContextTokens, assessment.maxContextTokens) -
          maxOutputTokens
    ) {
      reject(id, "context");
      continue;
    }
    const imageLimit =
      candidate.maxImages === null
        ? assessment.maxImages
        : Math.min(candidate.maxImages, assessment.maxImages ?? 0);
    if (
      (task.imageCount > 0 &&
        (imageLimit === null || task.imageCount > imageLimit)) ||
      (task.video && (!candidate.video || !assessment.video))
    ) {
      reject(id, "modality");
      continue;
    }
    if (!assessment.outputFormats.includes(task.outputFormat)) {
      reject(id, "output_format");
      continue;
    }
    let effort = override?.effort ?? settings.defaultEffort;
    const vocabulary: readonly RoutingEffort[] = candidate.effortVocabulary;
    if (!vocabulary.includes(assessment.minimumEffort)) {
      reject(id, "reasoning");
      continue;
    }
    if (
      routingEffortOrder[effort] < routingEffortOrder[assessment.minimumEffort]
    ) {
      if (!settings.allowEffortIncrease) {
        reject(id, "reasoning");
        continue;
      }
      effort = assessment.minimumEffort;
    }
    if (
      routingEffortOrder[effort] > routingEffortOrder[settings.maximumEffort] ||
      !assessment.efforts.includes(effort)
    ) {
      reject(id, "reasoning");
      continue;
    }
    const reserve = assessment.costReserve;
    if (
      task.inputTokens > reserve.inputTokens ||
      maxOutputTokens > reserve.outputTokens ||
      task.imageCount > reserve.imageCount ||
      (task.video && !reserve.video) ||
      !vocabulary.includes(reserve.effort) ||
      routingEffortOrder[effort] > routingEffortOrder[reserve.effort]
    ) {
      reject(id, "estimate_mismatch");
      continue;
    }
    // Health is checked after requirements: an incompatible failed endpoint must
    // not manufacture an independent-provider MiniMax exception.
    if (blockedProviders.includes(candidate.provider)) {
      reject(id, "provider_unavailable");
      continue;
    }
    if (!assessment.credentialsAvailable) {
      reject(id, "credentials_unavailable");
      continue;
    }
    if (!assessment.healthy) {
      reject(id, "health_unavailable");
      continue;
    }
    eligible.push({ settings, assessment, effort, maxOutputTokens });
  }
  const ordinary = eligible.filter(
    (value) => value.settings.id !== "minimax-m3.1-flash",
  );
  const outage =
    !ordinary.length &&
    rejections.some(
      (value) =>
        value.id !== "minimax-m3.1-flash" &&
        [
          "provider_unavailable",
          "credentials_unavailable",
          "health_unavailable",
        ].includes(value.reason),
    );
  const ranked = eligible
    .filter((value) => {
      if (
        value.settings.id !== "minimax-m3.1-flash" ||
        task.exception ||
        outage
      )
        return true;
      reject(value.settings.id, "exception_required");
      return false;
    })
    .sort(
      (a, b) =>
        a.assessment.suitabilityBand - b.assessment.suitabilityBand ||
        a.assessment.expectedCostMicros! - b.assessment.expectedCostMicros! ||
        b.settings.weight - a.settings.weight ||
        (a.settings.id < b.settings.id
          ? -1
          : a.settings.id > b.settings.id
            ? 1
            : 0),
    );
  rejections.sort(
    (a, b) =>
      generationCandidateIds.indexOf(a.id) -
      generationCandidateIds.indexOf(b.id),
  );
  const selected = ranked[0];
  if (!selected) return { status: "unavailable", policyRevision, rejections };
  const id = selected.settings.id;
  return {
    status: "selected",
    policyRevision,
    id,
    provider: generationCandidates[id].provider,
    model: generationCandidates[id].model,
    effort: selected.effort,
    maxOutputTokens: selected.maxOutputTokens,
    reason:
      id !== "minimax-m3.1-flash"
        ? "primary"
        : task.exception === "quality"
          ? "quality_exception"
          : task.exception === "capability"
            ? "capability_exception"
            : "provider_fallback",
    rejections,
  };
}

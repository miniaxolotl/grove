import { z } from "zod";
import { askEffortSchema } from "./ask-effort.ts";
import {
  generationCandidateIdSchema,
  generationTaskSchema,
  routingEffortSchema,
  routingWorkerBoundsSchema,
  routingOperationKindSchema,
  generationRoutingPolicySchema,
  generationRoutingManifestSchema,
} from "./model-routing.ts";

const money = z.number().int().nonnegative().max(1000000000000);
export const routingHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const routingIdentitySchema = z.string().min(1).max(512);
export const routingOperationLimitsSchema = routingWorkerBoundsSchema
  .extend({
    operationKind: routingOperationKindSchema.default("interactive"),
    snapshot: z
      .object({
        policy: generationRoutingPolicySchema,
        manifest: generationRoutingManifestSchema,
        effort: askEffortSchema.optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((input, ctx) => {
    // Interactive validation projects only bounds, not snapshot/kind metadata.
    if (input.operationKind === "interactive") {
      if (input.maxAttempts > 4 || input.deadlineMs > 180000)
        ctx.addIssue({
          code: "custom",
          message: "Interactive operation limits exceeded",
        });
    } else {
      const approved =
        input.snapshot.manifest.workerLimits?.[input.operationKind];
      if (
        !approved ||
        (
          [
            "maxAttempts",
            "maxQualityEscalations",
            "maxBudgetMicros",
            "maxAccountDailyMicros",
            "maxInstallationDailyMicros",
            "deadlineMs",
          ] as const
        ).some((field) => input[field] > approved[field])
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Approved worker operation limits are required",
        });
      }
    }
  });
export const routingAttemptSchema = z
  .object({
    stage: generationTaskSchema,
    stageKey: z
      .string()
      .regex(/^[a-zA-Z0-9:_-]{1,128}$/)
      .default("default"),
    complexity: z.enum(["simple", "standard", "complex"]),
    candidate: generationCandidateIdSchema,
    providerKey: routingHashSchema,
    manifestKey: routingHashSchema,
    inputHash: routingHashSchema,
    effort: routingEffortSchema,
    requestedEffort: routingEffortSchema,
    reservedInputTokens: z.number().int().nonnegative().max(1048576),
    maxOutputTokens: z.number().int().min(256).max(16384),
    reason: z.enum([
      "primary",
      "quality_exception",
      "capability_exception",
      "provider_fallback",
    ]),
    quality: z.boolean(),
    reserveMicros: money.min(1).max(1000000000),
  })
  .strict();
const tokens = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const routingSettlementSchema = z
  .object({
    outcome: z.enum(["succeeded", "rejected", "failed", "uncertain"]),
    costMicros: money.optional(),
    usage: z
      .object({
        inputTokens: tokens,
        outputTokens: tokens,
        reasoningTokens: tokens.optional(),
      })
      .strict()
      .optional(),
    errorCode: z
      .enum([
        "provider_credit_exhausted",
        "provider_authentication",
        "provider_rate_limited",
        "provider_unavailable",
        "provider_timeout",
        "provider_cancelled",
        "provider_invalid_request",
        "provider_invalid_response",
        "generation_refused",
        "generation_incomplete",
        "generation_invalid_response",
        "routing_validation_failed",
        "routing_stopped",
      ])
      .optional(),
    failure: z
      .object({
        scope: z.enum(["provider", "endpoint", "none"]),
        acceptance: z.enum(["rejected", "uncertain"]),
        retryAfterMs: z.number().int().min(0).max(3600000).nullable(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.outcome === "rejected" && value.costMicros !== 0)
      ctx.addIssue({
        code: "custom",
        message: "A confirmed rejection must record zero charge",
      });
    if (value.outcome === "uncertain" && value.costMicros !== undefined)
      ctx.addIssue({
        code: "custom",
        message: "Uncertain acceptance retains its reservation",
      });
  });
export const routingAttemptLeaseSchema = z
  .object({ id: z.uuid(), leaseId: z.uuid() })
  .strict();
export type RoutingOperationLimits = Omit<
  z.infer<typeof routingOperationLimitsSchema>,
  "operationKind"
> & {
  operationKind?: z.infer<typeof routingOperationKindSchema>;
};
export type RoutingAttemptInput = z.input<typeof routingAttemptSchema>;
export type RoutingSettlement = z.infer<typeof routingSettlementSchema>;
export type RoutingAttemptLease = z.infer<typeof routingAttemptLeaseSchema>;

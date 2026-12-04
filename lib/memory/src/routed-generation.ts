import type { Knex } from "@lib/database";
import {
  InferenceError,
  createRoutedCandidateProvider,
  generationInputReservation,
  selectGenerationRoute,
  type GenerationProvider,
  type GenerationRouteAssessment,
} from "@lib/ai";
import {
  generationCandidates,
  generationRoutingPolicySchema,
  generationRoutingManifestSchema,
  generationRoutingContextSchema,
  resolveAskEffort,
  routingSettlementSchema,
  routingOperationLimitsSchema,
  type GenerationRoutingPolicy,
  type GenerationRoutingManifest,
  type Usage,
} from "@lib/shared/models";
import { RoutingLedger } from "./routing-ledger.ts";
import { exactCacheKey as digest } from "./ai-cache.ts";

type Config = {
  policy: GenerationRoutingPolicy;
  manifest: GenerationRoutingManifest;
  credentials: Partial<Record<"deepinfra" | "minimax", string>>;
  current: () => Promise<{
    policy: GenerationRoutingPolicy;
    manifest: GenerationRoutingManifest;
  }>;
  createProvider?: typeof createRoutedCandidateProvider;
};
export const generationRoutingProfile = (
  _policy: GenerationRoutingPolicy,
  manifest: GenerationRoutingManifest,
) =>
  `routing-${digest(["routed-generation-v2", manifest.revision, manifest.outputFormat]).slice(0, 32)}`;
export const generationRoutingManifestKey = (
  manifest: GenerationRoutingManifest,
) =>
  digest({
    ...manifest,
    policy: null,
    limits: null,
    workerLimits: null,
    revokedPolicyRevisions: [],
  });
export const generationRoutingCredentialKey = (
  provider: "deepinfra" | "minimax",
  key: string,
) => digest([provider, key]);
const qualityFailure = (code: string | null) =>
  code !== null &&
  [
    "generation_invalid_response",
    "generation_incomplete",
    "routing_validation_failed",
  ].includes(code);
const cost = (
  input: number,
  output: number,
  rates: GenerationRoutingManifest["qualifications"][number],
) =>
  Number(
    (BigInt(input) * BigInt(rates.inputMicrosPerMillionTokens) +
      BigInt(output) * BigInt(rates.outputMicrosPerMillionTokens) +
      999999n) /
      1000000n,
  );

/** Only use inside an existing authorized, durable command/job. This does not
 * acknowledge a command or publish effects; source/profile/lease fences remain
 * with the owning worker. Missing qualification never re-enters legacy dispatch. */
export function createRoutedGenerationProvider(
  db: Knex,
  config: Config,
): GenerationProvider {
  const policy = generationRoutingPolicySchema.parse(config.policy);
  const manifest = generationRoutingManifestSchema.parse(config.manifest);
  const ledger = new RoutingLedger(db);
  const assertCurrent = async (
    pinnedPolicy: GenerationRoutingPolicy,
    pinnedManifest: GenerationRoutingManifest,
  ) => {
    const current = await config.current();
    if (
      !current.policy.enabled ||
      !pinnedPolicy.enabled ||
      current.manifest.revision !== pinnedManifest.revision ||
      current.manifest.revokedPolicyRevisions.includes(pinnedPolicy.revision) ||
      generationRoutingManifestKey(current.manifest) !==
        generationRoutingManifestKey(pinnedManifest)
    )
      throw new InferenceError("routing_policy_revoked", false);
  };
  return {
    profile: generationRoutingProfile(policy, manifest),
    async routingAdmission(operationKind = "interactive", effort) {
      await assertCurrent(policy, manifest);
      const bounds =
        operationKind === "interactive"
          ? manifest.limits
          : manifest.workerLimits?.[operationKind];
      if (!bounds)
        throw new InferenceError("routing_worker_limits_required", false);
      return routingOperationLimitsSchema.parse({
        ...bounds,
        operationKind,
        snapshot: { policy, manifest, ...(effort ? { effort } : {}) },
      });
    },
    async cacheIdentity(
      accountId,
      operationId,
      operationKind = "interactive",
      effort,
    ) {
      await assertCurrent(policy, manifest);
      const existing = await ledger.inspect(accountId, operationId);
      if (existing && existing.state !== "open")
        throw new InferenceError(
          existing.state === "uncertain"
            ? "routing_uncertain"
            : "routing_stopped",
          false,
        );
      const bounds =
        operationKind === "interactive"
          ? manifest.limits
          : manifest.workerLimits?.[operationKind];
      if (!bounds)
        throw new InferenceError("routing_worker_limits_required", false);
      const { snapshot } = await ledger.open(accountId, operationId, {
        ...bounds,
        operationKind,
        snapshot: { policy, manifest, ...(effort ? { effort } : {}) },
      });
      await assertCurrent(snapshot.policy, snapshot.manifest);
      return digest(["routed-result-v1", snapshot, config.credentials]);
    },
    async generate(schema, instructions, sources, options) {
      const context = generationRoutingContextSchema.safeParse(
        options?.routing,
      );
      if (!context.success)
        throw new InferenceError("routing_context_required", false);
      if (!options?.beforeAttempt)
        throw new InferenceError("routing_authorization_required", false);
      const {
        accountId,
        operationId,
        operationKind,
        task,
        complexity,
        stageKey,
        effort: choice,
      } = context.data;
      options?.signal?.throwIfAborted();
      await assertCurrent(policy, manifest);
      const bounds =
        operationKind === "interactive"
          ? manifest.limits
          : manifest.workerLimits?.[operationKind];
      if (!bounds)
        throw new InferenceError("routing_worker_limits_required", false);
      const opened = await ledger.open(accountId, operationId, {
        ...bounds,
        operationKind,
        snapshot: { policy, manifest, ...(choice ? { effort: choice } : {}) },
      });
      const pinned = opened.snapshot;
      const reservation = generationInputReservation(
        schema,
        instructions,
        sources,
        options?.context,
      );
      let sends = 0;
      let total: Usage = { inputTokens: 0, outputTokens: 0 };
      while (true) {
        options?.signal?.throwIfAborted();
        await assertCurrent(pinned.policy, pinned.manifest);
        await options?.beforeAttempt?.();
        const state = await ledger.inspect(accountId, operationId);
        if (!state || state.state !== "open")
          throw new InferenceError(
            state?.state === "uncertain"
              ? "routing_uncertain"
              : "routing_stopped",
            false,
          );
        const stageAttempts = state.attempts.filter(
          (row) => row.stage === task && row.stageKey === stageKey,
        );
        if (stageAttempts.some((row) => row.outcome === "succeeded"))
          throw new InferenceError("routing_reconciliation_required", false);
        const quality = stageAttempts.some((row) =>
          qualityFailure(row.errorCode),
        );
        const remainingTimeMs = Math.max(
          0,
          state.deadline.getTime() - Date.now(),
        );
        const assessments: GenerationRouteAssessment[] = [];
        for (const qualification of pinned.manifest.qualifications) {
          if (
            qualification.task !== task ||
            qualification.complexity !== complexity ||
            qualification.policyRevision !== pinned.policy.revision
          )
            continue;
          const candidate = generationCandidates[qualification.id];
          const settings = pinned.policy.candidates.find(
            (value) => value.id === qualification.id,
          )!;
          const override = settings.overrides.find(
            (value) => value.task === task,
          );
          const output = override?.maxOutputTokens ?? settings.maxOutputTokens;
          const effort = resolveAskEffort(
            settings,
            task,
            qualification,
            pinned.effort,
          );
          const reserved = Math.max(
            1,
            cost(reservation.inputTokens, output, qualification),
          );
          const domain = digest([
            candidate.provider,
            config.credentials[candidate.provider],
          ]);
          assessments.push({
            id: qualification.id,
            policyRevision: qualification.policyRevision,
            task,
            complexity,
            approved: qualification.approved,
            qualified:
              effort !== null &&
              qualification.qualified &&
              !stageAttempts.some((row) => row.candidate === qualification.id),
            suitabilityBand: qualification.suitabilityBand,
            durationMs: qualification.durationMs,
            maxContextTokens: qualification.maxContextTokens,
            maxOutputTokens: qualification.maxOutputTokens,
            outputFormats: qualification.outputFormats,
            efforts: qualification.efforts,
            minimumEffort: qualification.minimumEffort,
            credentialsAvailable:
              !!config.credentials[candidate.provider]?.trim(),
            healthy: await ledger.healthy(accountId, domain, qualification.id),
            expectedCostMicros: Math.ceil(
              (reserved * qualification.acceptedResultCostBps) / 10000,
            ),
            attemptCostMicros: reserved,
            costReserve: {
              inputTokens: reservation.inputTokens,
              outputTokens: output,
              imageCount: 0,
              video: false,
              effort: effort ?? settings.defaultEffort,
            },
            maxImages: 0,
            video: false,
          });
        }
        const selection = selectGenerationRoute({
          policy: pinned.policy,
          request: {
            task,
            complexity,
            effort: pinned.effort,
            inputTokens: reservation.inputTokens,
            imageCount: 0,
            video: false,
            outputFormat: pinned.manifest.outputFormat,
            remainingBudgetMicros: Math.max(
              0,
              state.maxBudgetMicros - state.spentMicros,
            ),
            remainingTimeMs,
            exception: quality ? "quality" : null,
          },
          assessments,
        });
        if (selection.status !== "selected")
          throw new InferenceError("routing_unavailable", false);
        const assessment = assessments.find(
          (value) => value.id === selection.id,
        )!;
        const rates = pinned.manifest.qualifications.find(
          (value) =>
            value.id === selection.id &&
            value.task === task &&
            value.complexity === complexity &&
            value.policyRevision === pinned.policy.revision,
        )!;
        const provider = (
          config.createProvider ?? createRoutedCandidateProvider
        )({
          id: selection.id,
          effort: selection.effort,
          maxOutputTokens: selection.maxOutputTokens,
          timeoutMs: Math.max(100, Math.min(90000, remainingTimeMs)),
          outputFormat: pinned.manifest.outputFormat,
          apiKey: config.credentials[selection.provider]!,
        });
        const lease = await ledger.reserve(accountId, operationId, {
          stage: task,
          stageKey,
          manifestKey: generationRoutingManifestKey(pinned.manifest),
          complexity,
          candidate: selection.id,
          providerKey: digest([
            selection.provider,
            config.credentials[selection.provider],
          ]),
          inputHash: digest([
            task,
            complexity,
            reservation.inputHash,
            ...(pinned.effort ? [pinned.effort] : []),
          ]),
          effort: selection.effort,
          requestedEffort:
            pinned.policy.candidates
              .find((value) => value.id === selection.id)!
              .overrides.find((value) => value.task === task)?.effort ??
            pinned.policy.candidates.find((value) => value.id === selection.id)!
              .defaultEffort,
          reservedInputTokens: reservation.inputTokens,
          maxOutputTokens: selection.maxOutputTokens,
          reason: quality
            ? "quality_exception"
            : stageAttempts.length
              ? "provider_fallback"
              : selection.reason,
          quality,
          reserveMicros: assessment.attemptCostMicros!,
        });
        let usage: Usage | undefined;
        let dispatched = false;
        try {
          if (sends > 0) {
            if (!options?.onAdditionalAttempt)
              throw new InferenceError(
                "routing_attempt_admission_required",
                false,
              );
            await options.onAdditionalAttempt();
          }
          await assertCurrent(pinned.policy, pinned.manifest);
          await options.beforeAttempt();
          await assertCurrent(pinned.policy, pinned.manifest);
          options?.signal?.throwIfAborted();
          // Admission and authorization can wait on durable locks. Their time
          // belongs to this operation too; never restart the earlier budget.
          const dispatchTimeMs = state.deadline.getTime() - Date.now();
          if (dispatchTimeMs <= 0)
            throw new InferenceError("routing_deadline", false);
          dispatched = true;
          sends++;
          const value = await provider.generate(schema, instructions, sources, {
            ...options,
            // Candidate effort has already been qualified and pinned. Do not let
            // the legacy adapter reinterpret the public choice a second time.
            effort: undefined,
            signal: AbortSignal.any([
              AbortSignal.timeout(dispatchTimeMs),
              ...(options?.signal ? [options.signal] : []),
            ]),
            onUsage: (value) => {
              usage = value;
            },
          });
          options?.signal?.throwIfAborted();
          options?.validateGeneration?.(value);
          await assertCurrent(pinned.policy, pinned.manifest);
          if (
            !(await ledger.settle(accountId, lease, {
              outcome: "succeeded",
              ...(usage
                ? {
                    usage,
                    costMicros: cost(
                      usage.inputTokens,
                      usage.outputTokens,
                      rates,
                    ),
                  }
                : {}),
            }))
          )
            throw new InferenceError("routing_lease_lost", false);
          return value;
        } catch (error) {
          const inference =
            error instanceof InferenceError
              ? error
              : new InferenceError("routing_stopped", false);
          const uncertain =
            dispatched && inference.failure?.acceptance === "uncertain";
          const rejected =
            !dispatched || inference.failure?.acceptance === "rejected";
          const failure = inference.failure;
          const code = routingSettlementSchema.shape.errorCode.safeParse(
            inference.code,
          );
          await ledger.settle(accountId, lease, {
            outcome: uncertain ? "uncertain" : rejected ? "rejected" : "failed",
            ...(!uncertain && rejected
              ? { costMicros: 0 }
              : !uncertain && usage
                ? {
                    costMicros: cost(
                      usage.inputTokens,
                      usage.outputTokens,
                      rates,
                    ),
                    usage,
                  }
                : {}),
            errorCode: code.success ? code.data : "routing_stopped",
            ...(failure ? { failure } : {}),
          });
          const recover =
            !uncertain &&
            (qualityFailure(inference.code) ||
              (rejected &&
                [
                  "provider_credit_exhausted",
                  "provider_authentication",
                  "provider_rate_limited",
                  "provider_unavailable",
                ].includes(inference.code)));
          if (!recover) throw error;
        } finally {
          if (usage) {
            total = {
              inputTokens: total.inputTokens + usage.inputTokens,
              outputTokens: total.outputTokens + usage.outputTokens,
            };
            options?.onUsage?.(total);
          }
        }
      }
    },
  };
}

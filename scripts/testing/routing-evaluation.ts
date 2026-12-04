import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  selectGenerationRoute,
  type GenerationRouteAssessment,
} from "../../lib/ai/src/routing.ts";
import {
  generationCandidates,
  generationCandidateIds,
  generationRoutingPolicySchema,
  generationTaskSchema,
  type RoutingEffort,
} from "../../lib/shared/src/model-routing.ts";
import { writeEvaluationReport } from "./relationship-evaluation.ts";

/** Synthetic policy contracts only. No prompts, model calls or quality evidence. */
export function evaluateRoutingContracts() {
  const scenarios = [
    "ordinary",
    "provider_outage",
    "missing_credentials",
    "unqualified",
    "disabled",
    "budget_exhausted",
  ] as const;
  const results = generationTaskSchema.options.flatMap((task) =>
    (["simple", "standard", "complex"] as const).flatMap((complexity) =>
      scenarios.map((scenario) => {
        const policy = generationRoutingPolicySchema.parse({
          enabled: scenario !== "disabled",
        });
        const assessments: GenerationRouteAssessment[] =
          generationCandidateIds.map((id, index) => {
            const catalog = generationCandidates[id];
            const effort: RoutingEffort =
              id === "llama-3.1-8b"
                ? "omit"
                : id === "minimax-m3.1-flash"
                  ? "low"
                  : "none";
            return {
              id,
              task,
              complexity,
              policyRevision: 1,
              approved: true,
              qualified:
                scenario !== "unqualified" &&
                !(id === "llama-3.1-8b" && complexity === "complex"),
              credentialsAvailable: scenario !== "missing_credentials",
              healthy:
                scenario !== "provider_outage" ||
                catalog.provider !== "deepinfra",
              suitabilityBand: (complexity === "simple"
                ? [0, 1, 2, 3]
                : complexity === "standard"
                  ? [2, 0, 1, 3]
                  : [3, 1, 0, 2])[index],
              // Illustrative relative units, not current provider tariffs or measured costs.
              expectedCostMicros: [20, 70, 75, 150][index],
              attemptCostMicros: [20, 70, 75, 150][index],
              costReserve: {
                inputTokens: 1000,
                outputTokens: 4096,
                imageCount: 0,
                video: false,
                effort,
              },
              durationMs: 100,
              maxContextTokens: catalog.maxContextTokens,
              maxOutputTokens: 4096,
              maxImages: 0,
              video: false,
              outputFormats: ["tool"],
              efforts: [effort],
              minimumEffort: effort,
            };
          });
        const selection = selectGenerationRoute({
          policy,
          assessments,
          request: {
            task,
            complexity,
            inputTokens: 1000,
            imageCount: 0,
            video: false,
            outputFormat: "tool",
            exception: null,
            remainingBudgetMicros: scenario === "budget_exhausted" ? 0 : 1000,
            remainingTimeMs: 1000,
          },
        });
        const expected =
          scenario === "disabled"
            ? "disabled"
            : scenario === "provider_outage"
              ? "minimax-m3.1-flash"
              : scenario !== "ordinary"
                ? "unavailable"
                : complexity === "simple"
                  ? "llama-3.1-8b"
                  : complexity === "standard"
                    ? "hy4-flash"
                    : "inkling-2-mini";
        const actual =
          selection.status === "selected" ? selection.id : selection.status;
        return {
          task,
          complexity,
          scenario,
          expected,
          actual,
          passed: actual === expected,
        };
      }),
    ),
  );
  return {
    kind: "offline-routing-contracts" as const,
    providerCalls: 0,
    liveQualityQualified: false,
    tasks: [...generationTaskSchema.options],
    passed: results.filter((result) => result.passed).length,
    failed: results.filter((result) => !result.passed).length,
    results,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const output = process.argv
    .slice(2)
    .find((arg) => arg.startsWith("--out="))
    ?.slice(6);
  if (!output)
    throw new Error(
      "Use --out=<report.json>; this evaluation never calls a provider",
    );
  const report = evaluateRoutingContracts();
  if (report.failed) throw new Error("routing_contract_evaluation_failed");
  await writeEvaluationReport(output, {
    ...report,
    source: {
      commit: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      dirty: !!execFileSync("git", ["status", "--porcelain"], {
        encoding: "utf8",
      }).trim(),
    },
  });
  console.log(
    JSON.stringify({
      passed: report.passed,
      failed: report.failed,
      providerCalls: 0,
      liveQualityQualified: false,
    }),
  );
}

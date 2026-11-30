"use client";

import {
  generationCandidates,
  generationRoutingPolicySchema,
  generationTaskSchema,
  routingEffortOrder,
  type GenerationRoutingPolicy,
  type GenerationCandidateId,
  type RoutingEffort,
} from "@lib/shared/models";
import { Select } from "./ui/select";

const defaultPolicy = generationRoutingPolicySchema.parse({});
const names: Record<GenerationCandidateId, string> = {
  "llama-3.1-8b": "Llama 3.1 8B",
  "hy4-flash": "Tencent HY4 Flash",
  "inkling-2-mini": "Inkling 2 Mini",
  "minimax-m3.1-flash": "MiniMax M3.1 Flash",
};
const tasks = {
  title_tags: "Titles and tags",
  summary: "Summaries",
  ask_planner: "Ask planning",
  ask_answer: "Ask replies",
  document_organization: "Document organization",
  write_preview: "Writing previews",
  relationship_judgment: "Related notes",
  assistance_actions: "Action lists",
  assistance_filing: "Notebook suggestions",
  assistance_cleanup: "Notebook review",
  assistance_digest: "Visit digests",
};
type CandidateSettings = GenerationRoutingPolicy["candidates"][number];
function effortLabel(id: GenerationCandidateId, effort: RoutingEffort) {
  if (effort === "omit") return "No dedicated control";
  if (effort === "none")
    return id === "hy4-flash" ? "Off" : "Minimum (still reasons)";
  if (effort === "xhigh") return "Extra high";
  return effort.charAt(0).toUpperCase() + effort.slice(1);
}

/** Installation controls only. Catalog support is not provider qualification. */
export function GenerationRoutingSettings({
  value,
  disabled,
  onChange,
}: {
  value?: GenerationRoutingPolicy;
  disabled: boolean;
  onChange: (value: GenerationRoutingPolicy) => void;
}) {
  const policy = value ?? defaultPolicy;
  function update(
    id: GenerationCandidateId,
    patch: Partial<CandidateSettings>,
  ) {
    onChange({
      ...policy,
      candidates: policy.candidates.map((candidate) =>
        candidate.id === id ? { ...candidate, ...patch } : candidate,
      ),
    });
  }
  return (
    <fieldset className="generation-routing-settings" disabled={disabled}>
      <legend className="sr-only">Automatic generation routing</legend>
      <label className="check">
        <input
          type="checkbox"
          checked={policy.enabled}
          onChange={(event) =>
            onChange({ ...policy, enabled: event.target.checked })
          }
        />
        Enable automatic routing
      </label>
      <p className="settings-section-description">
        Deployment credentials and task approval are required.
      </p>
      <details className="generation-routing-candidates">
        <summary>Model preferences and reasoning</summary>
        <p className="settings-section-description">
          Task fit, then cost, then preference—not traffic shares. MiniMax stays
          exception-only.
        </p>
        {policy.candidates.map((candidate) => {
          const catalog = generationCandidates[candidate.id];
          const name = names[candidate.id];
          const supported: readonly RoutingEffort[] = catalog.effortVocabulary;
          const withinCeiling = supported.filter(
            (effort) =>
              routingEffortOrder[effort] <=
              routingEffortOrder[candidate.maximumEffort],
          );
          const floor = Math.max(
            routingEffortOrder[candidate.defaultEffort],
            ...candidate.overrides.map(
              (override) =>
                routingEffortOrder[override.effort ?? candidate.defaultEffort],
            ),
          );
          const options = (efforts: readonly RoutingEffort[]) =>
            efforts.map((effort) => ({
              value: effort,
              label: effortLabel(candidate.id, effort),
            }));
          return (
            <details
              key={candidate.id}
              className="generation-routing-candidate"
            >
              <summary>
                {name}
                <span>
                  {candidate.enabled
                    ? `Preference ${candidate.weight}`
                    : "Excluded"}
                </span>
              </summary>
              <label className="check">
                <input
                  type="checkbox"
                  checked={candidate.enabled}
                  onChange={(event) =>
                    update(candidate.id, { enabled: event.target.checked })
                  }
                />
                Include {name}
              </label>
              <div className="settings-provider-fields">
                <label>
                  Preference
                  <input
                    aria-label={`${name} preference`}
                    type="number"
                    min={0}
                    max={1000}
                    required
                    value={candidate.weight}
                    onChange={(event) =>
                      update(candidate.id, {
                        weight: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label>
                  Output token ceiling
                  <input
                    aria-label={`${name} output token ceiling`}
                    type="number"
                    min={256}
                    max={16384}
                    required
                    value={candidate.maxOutputTokens}
                    onChange={(event) =>
                      update(candidate.id, {
                        maxOutputTokens: Number(event.target.value),
                      })
                    }
                  />
                </label>
                {catalog.reasoning === "unsupported" ? (
                  <p className="settings-section-description">
                    No dedicated reasoning control.
                  </p>
                ) : (
                  <>
                    <Select
                      label="Default effort"
                      aria-label={`${name} default effort`}
                      disabled={disabled}
                      value={candidate.defaultEffort}
                      options={options(withinCeiling)}
                      onValueChange={(effort) =>
                        update(candidate.id, {
                          defaultEffort: effort as RoutingEffort,
                        })
                      }
                    />
                    <Select
                      label="Effort ceiling"
                      aria-label={`${name} effort ceiling`}
                      disabled={disabled}
                      value={candidate.maximumEffort}
                      options={options(supported).map((option) => ({
                        ...option,
                        disabled:
                          routingEffortOrder[option.value as RoutingEffort] <
                          floor,
                      }))}
                      onValueChange={(effort) =>
                        update(candidate.id, {
                          maximumEffort: effort as RoutingEffort,
                        })
                      }
                    />
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={candidate.allowEffortIncrease}
                        onChange={(event) =>
                          update(candidate.id, {
                            allowEffortIncrease: event.target.checked,
                          })
                        }
                      />
                      Allow higher effort up to the ceiling
                    </label>
                  </>
                )}
              </div>
              <p className="settings-section-description">
                {catalog.reasoning === "always" ? "Reasoning remains on. " : ""}
                The output ceiling includes reasoning tokens.
              </p>
              <details className="generation-routing-overrides">
                <summary>Task overrides</summary>
                {generationTaskSchema.options.map((task) => {
                  const override = candidate.overrides.find(
                    (entry) => entry.task === task,
                  );
                  function setOverride(
                    patch: Partial<NonNullable<typeof override>>,
                  ) {
                    const next = { ...override, task, ...patch };
                    update(candidate.id, {
                      overrides: [
                        ...candidate.overrides.filter(
                          (entry) => entry.task !== task,
                        ),
                        ...(next.effort !== undefined ||
                        next.maxOutputTokens !== undefined
                          ? [next]
                          : []),
                      ],
                    });
                  }
                  return (
                    <fieldset
                      key={task}
                      className="settings-provider-fields generation-routing-task"
                    >
                      <legend>{tasks[task]}</legend>
                      {catalog.reasoning !== "unsupported" && (
                        <Select
                          label="Effort"
                          aria-label={`${name} ${tasks[task]} effort`}
                          disabled={disabled}
                          value={override?.effort ?? "inherit"}
                          options={[
                            { value: "inherit", label: "Use model default" },
                            ...options(withinCeiling),
                          ]}
                          onValueChange={(effort) =>
                            setOverride({
                              effort:
                                effort === "inherit"
                                  ? undefined
                                  : (effort as RoutingEffort),
                            })
                          }
                        />
                      )}
                      <label>
                        Output tokens
                        <input
                          aria-label={`${name} ${tasks[task]} output tokens`}
                          type="number"
                          min={256}
                          max={candidate.maxOutputTokens}
                          placeholder="Use model ceiling"
                          value={override?.maxOutputTokens ?? ""}
                          onChange={(event) =>
                            setOverride({
                              maxOutputTokens:
                                event.target.value === ""
                                  ? undefined
                                  : Number(event.target.value),
                            })
                          }
                        />
                      </label>
                    </fieldset>
                  );
                })}
              </details>
            </details>
          );
        })}
      </details>
    </fieldset>
  );
}

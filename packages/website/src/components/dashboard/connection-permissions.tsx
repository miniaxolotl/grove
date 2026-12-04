import { useId, useRef, useState } from "react";
import {
  capabilities,
  ConnectionAccessPreset as Preset,
  type ConnectApproval,
  type ConnectInput,
} from "@lib/shared/contracts";
import { notebookOptions } from "@/lib/notebooks";
import { NotebookPicker } from "./notebook-picker";
import { useNotebooks } from "./notebooks-provider";

export type PermissionDraft = Omit<ConnectApproval, "name" | "expiresAt">;

const actionLabels = {
  "memory:read": "Read notes",
  "memory:write": "Save and update notes",
  "memory:delete": "Delete notes",
};

function PermissionSwitch({
  label,
  checked,
  onChange,
  description,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: string;
}) {
  const id = useId();
  return (
    <label className="ai-preference">
      <span className="ai-preference-copy">
        {label}
        {description && (
          <span id={id} className="ai-preference-description">
            {description}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        aria-describedby={description ? id : undefined}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function ConnectionPermissions({
  draft,
  change,
  project,
  oauth,
}: {
  draft: PermissionDraft;
  change: (patch: Partial<PermissionDraft>) => void;
  project?: ConnectInput["project"];
  oauth: boolean;
}) {
  const { projects, error, loading, reload } = useNotebooks();
  const [editingMultiple, setEditingMultiple] = useState(false);
  const pickerId = useId();
  const checklist = useRef<HTMLFieldSetElement>(null);
  const current = project
    ? projects.find((item) => item.identity === project.identity)
    : undefined;
  const ids = draft.projectIds.filter((id) => id !== current?.id);
  const selectedCurrent =
    draft.currentProject ||
    (!!current && draft.projectIds.includes(current.id));
  const selected = selectedCurrent ? ["current", ...ids] : ids;
  const options = notebookOptions(projects).filter(
    (p) => p.value !== current?.id,
  );
  if (project)
    options.unshift({
      value: "current",
      label: project.name,
      name: project.name,
      parentPath: "",
    });
  const actions = draft.capabilities;
  let preset = Preset.Custom;
  if (
    draft.personal &&
    draft.allProjects &&
    capabilities.every((c) => actions.includes(c)) &&
    (!oauth || (draft.writingEnabled && draft.sharingEnabled))
  ) {
    preset = Preset.All;
  } else if (
    !draft.personal &&
    !draft.allProjects &&
    selected.length <= 1 &&
    !draft.writingEnabled &&
    !draft.sharingEnabled &&
    actions.includes("memory:read") &&
    !actions.includes("memory:delete")
  ) {
    preset = actions.includes("memory:write")
      ? Preset.WriteNotebook
      : Preset.ReadNotebook;
  }
  function selectNotebooks(values: string[]) {
    change({
      allProjects: false,
      currentProject: values.includes("current"),
      projectIds: values.filter((value) => value !== "current"),
    });
  }
  function applyPreset(value: string) {
    const all = value === Preset.All;
    const target =
      !all && selected.length === 1
        ? selected[0]
        : project
          ? "current"
          : undefined;
    setEditingMultiple(false);
    change({
      capabilities: all
        ? [...capabilities]
        : value === Preset.WriteNotebook
          ? ["memory:read", "memory:write"]
          : ["memory:read"],
      personal: all,
      allProjects: all,
      projectIds: !all && target && target !== "current" ? [target] : [],
      currentProject: !!project && (all || target === "current"),
      ...(oauth ? { writingEnabled: all, sharingEnabled: all } : {}),
    });
    if (!all && !target) document.getElementById(pickerId)?.focus();
  }
  const notebookValue = draft.allProjects
    ? "all"
    : selected.length > 1
      ? "selection"
      : (selected[0] ?? "none");
  return (
    <div className="connection-permissions">
      <label>
        Access
        <select
          value={preset}
          onChange={(event) => applyPreset(event.target.value)}
        >
          <option value={Preset.All}>All access</option>
          <option value={Preset.ReadNotebook}>Read one notebook</option>
          <option value={Preset.WriteNotebook}>
            Read and write one notebook
          </option>
          {preset === Preset.Custom && (
            <option value={Preset.Custom} disabled>
              Custom
            </option>
          )}
        </select>
      </label>
      <fieldset>
        <legend>Notes</legend>
        {capabilities.map((action) => (
          <PermissionSwitch
            key={action}
            label={actionLabels[action]}
            checked={actions.includes(action)}
            onChange={(checked) =>
              change({
                capabilities: capabilities.filter((c) =>
                  c === action ? checked : actions.includes(c),
                ),
              })
            }
          />
        ))}
      </fieldset>
      <fieldset>
        <legend>Where</legend>
        <PermissionSwitch
          label="Personal notes"
          checked={draft.personal}
          onChange={(personal) => change({ personal })}
        />
        <NotebookPicker
          id={pickerId}
          label="Notebooks"
          value={notebookValue}
          placeholder={
            selected.length ? "1 selected notebook" : "Choose a notebook"
          }
          options={[
            { value: "all", label: "All current and future notebooks" },
            { value: "none", label: "None" },
            ...options,
            ...(selected.length > 1
              ? [
                  {
                    value: "selection",
                    label: `${selected.length} selected notebooks`,
                    disabled: true,
                  },
                ]
              : []),
            { value: "multiple", label: "Choose multiple notebooks…" },
          ]}
          onValueChange={(value) => {
            setEditingMultiple(value === "multiple");
            if (value === "multiple") {
              if (draft.allProjects) selectNotebooks([]);
              requestAnimationFrame(() => checklist.current?.focus());
            } else if (value === "all") {
              change({
                allProjects: true,
                projectIds: [],
                currentProject: !!project,
              });
            } else {
              selectNotebooks(value === "none" ? [] : [value]);
            }
          }}
        />
        {editingMultiple && (
          <fieldset
            className="permission-notebooks"
            ref={checklist}
            tabIndex={-1}
          >
            <legend>Choose notebooks</legend>
            {options.map(({ value, label }) => (
              <label className="check" key={value}>
                <input
                  type="checkbox"
                  checked={!draft.allProjects && selected.includes(value)}
                  onChange={(event) => {
                    const previous = draft.allProjects ? [] : selected;
                    selectNotebooks(
                      event.target.checked
                        ? [...previous, value]
                        : previous.filter((id) => id !== value),
                    );
                  }}
                />
                {label}
              </label>
            ))}
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setEditingMultiple(false);
                document.getElementById(pickerId)?.focus();
              }}
            >
              Done
            </button>
          </fieldset>
        )}
        {!draft.allProjects || editingMultiple ? (
          error ? (
            <p role="alert">
              Notebooks couldn’t load.{" "}
              <button className="text-button" type="button" onClick={reload}>
                Retry notebooks
              </button>
            </p>
          ) : loading ? (
            <p role="status">Loading notebooks…</p>
          ) : !options.length ? (
            <p>No notebooks available.</p>
          ) : null
        ) : null}
      </fieldset>
      {oauth && (
        <fieldset>
          <legend>Extra permissions</legend>
          <PermissionSwitch
            label="AI writing tools"
            description="Sends selected text and nearby context when you use a tool and consent."
            checked={!!draft.writingEnabled}
            onChange={(writingEnabled) => change({ writingEnabled })}
          />
          <PermissionSwitch
            label="Share links"
            description="Anyone with a link can view the shared note."
            checked={!!draft.sharingEnabled}
            onChange={(sharingEnabled) => change({ sharingEnabled })}
          />
        </fieldset>
      )}
    </div>
  );
}

import {
  AiPreferenceGroup as Group,
  preferenceGroupBehavior,
  type AiAvailability,
  type PreferenceKey,
} from "@lib/shared/preferences";
import type { AccountSettings } from "@lib/shared/account-settings";
import type { SpeechVoice } from "@lib/shared/speech-voices";
import { VoicePreference } from "./voice-chooser";
import Link from "next/link";

const groups: {
  id: Group;
  title: string;
  features: {
    key: PreferenceKey;
    label: string;
    description: string;
    provider?: keyof AiAvailability;
  }[];
}[] = [
  {
    id: Group.Organization,
    title: "Organization",
    features: [
      {
        key: "titlesTagsEnabled",
        label: "Titles and tags",
        description: "Create short titles and topic tags for your notes.",
        provider: "generation",
      },
      {
        key: "classificationEnabled",
        label: "Note classification",
        description: "Suggest types for notes set to automatic.",
        provider: "classification",
      },
      {
        key: "filingEnabled",
        label: "Suggested filing",
        description: "Suggest a notebook when you ask where a note belongs.",
        provider: "generation",
      },
    ],
  },
  {
    id: Group.Relationships,
    title: "Related notes and notebooks",
    features: [
      {
        key: "noteConnectionsEnabled",
        label: "Linked notes",
        description: "Find related, overlapping, or conflicting notes.",
        provider: "generation",
      },
      {
        key: "notebookConnectionsEnabled",
        label: "Connected notebooks",
        description: "Find shared themes across notebooks.",
        provider: "generation",
      },
      {
        key: "cleanupEnabled",
        label: "Guided cleanup",
        description:
          "Review duplicate or conflicting notes and choose what to keep.",
        provider: "generation",
      },
    ],
  },
  {
    id: Group.Summaries,
    title: "Summaries",
    features: [
      {
        key: "notebookSummariesEnabled",
        label: "Notebook summaries",
        description: "Summarize the notes in each notebook.",
        provider: "generation",
      },
      {
        key: "personalSummaryEnabled",
        label: "Personal summary",
        description: "Summarize your saved preferences and facts in About you.",
        provider: "generation",
      },
      {
        key: "progressSummariesEnabled",
        label: "Progress summaries",
        description: "Summarize handoffs for the next session.",
        provider: "generation",
      },
      {
        key: "digestsEnabled",
        label: "Change digests",
        description: "Summarize changes since your last visit when you ask.",
        provider: "generation",
      },
    ],
  },
  {
    id: Group.Ask,
    title: "Ask Grove",
    features: [
      {
        key: "askEnabled",
        label: "Answers and writing",
        description:
          "Answer questions and draft changes using your notes. Review changes before applying.",
        provider: "generation",
      },
      {
        key: "actionListsEnabled",
        label: "Action lists",
        description: "Find action items in selected notes when you ask.",
        provider: "generation",
      },
    ],
  },
  {
    id: Group.Agents,
    title: "Connected agents",
    features: [
      {
        key: "recallEnabled",
        label: "Automatic recall",
        description:
          "Let connected agents find useful notes when starting work.",
      },
      {
        key: "captureEnabled",
        label: "Automatic capture",
        description:
          "Let connected agents save confirmed details as they work.",
      },
    ],
  },
  {
    id: Group.Speech,
    title: "Speech",
    features: [
      {
        key: "transcriptionEnabled",
        label: "Recording transcription",
        description:
          "Transcribe recordings on request. Review text before saving.",
        provider: "transcription",
      },
      {
        key: "readAloudEnabled",
        label: "Read aloud",
        description:
          "Create audio on request. Earlier versions stay cached for seven days.",
        provider: "synthesis",
      },
    ],
  },
];

export function AiPreferences({
  value,
  availability,
  onChange,
  voices,
}: {
  value: AccountSettings;
  availability?: AiAvailability;
  onChange: (value: AccountSettings) => void;
  voices?: SpeechVoice[];
}) {
  function renderGroup(
    { id, title, features }: (typeof groups)[number],
    open = false,
  ) {
    return (
      <fieldset className="ai-preference-group" key={id}>
        <legend className={open ? undefined : "sr-only"}>{title}</legend>
        {features.map(({ key, label, description, provider }) => (
          <label className="ai-preference" key={key}>
            <span className="ai-preference-copy">
              <span className="ai-preference-label">
                <span id={`${key}-label`}>{label}</span>
                {provider && availability?.[provider] === false && (
                  <span className="settings-badge" aria-hidden="true">
                    Unavailable
                  </span>
                )}
              </span>
              <span
                id={`${key}-description`}
                className="ai-preference-description"
              >
                {description}
                {provider && availability?.[provider] === false && (
                  <span className="sr-only">
                    {" "}
                    Currently unavailable. Your choice will be saved.
                  </span>
                )}
              </span>
            </span>
            <input
              type="checkbox"
              name={key}
              aria-labelledby={`${key}-label`}
              aria-describedby={`${key}-description`}
              checked={value[key]}
              onChange={(event) =>
                onChange({ ...value, [key]: event.target.checked })
              }
            />
          </label>
        ))}
        {preferenceGroupBehavior[id].voicePreference &&
          value.readAloudEnabled && (
            <VoicePreference
              value={value.readAloudVoiceId}
              voices={voices}
              onChange={(readAloudVoiceId) =>
                onChange({ ...value, readAloudVoiceId })
              }
            />
          )}
        {preferenceGroupBehavior[id].permissionHelp && (
          <p className="text-sm text-muted">
            Apps still need your permission to access notes.{" "}
            <Link className="text-button" href="/app/settings/connections">
              Manage connections
            </Link>
          </p>
        )}
      </fieldset>
    );
  }
  return (
    <div className="settings-option-groups">
      {groups
        .filter(({ id }) => preferenceGroupBehavior[id].initiallyOpen)
        .map((group) => renderGroup(group, true))}
      {groups
        .filter(({ id }) => !preferenceGroupBehavior[id].initiallyOpen)
        .map((group) => (
          <details key={group.id} className="settings-options">
            <summary>{group.title}</summary>
            {renderGroup(group)}
          </details>
        ))}
    </div>
  );
}

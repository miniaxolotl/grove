"use client";

import { useEffect, useState } from "react";
import { useEnhancedConsent } from "@/lib/writing/enhanced";
import {
  dictionaryWordKey,
  personalWordLimit,
  writingRules,
  type WritingRule,
} from "@lib/shared/writing-settings";
import {
  loadWritingSettings,
  saveWritingSettings,
  subscribeWritingSettings,
  changeWritingSettings,
  confirmWritingRegion,
  loadWritingPreferences,
  defaultWritingSettings,
  type WritingSettings,
} from "@/lib/writing/settings";
import { WritingLocaleFields } from "@/components/writing-locale";
import { resolveWritingLocale } from "@lib/shared/writing-locales";
import { enhancedWritingProfile } from "@lib/shared/writing-enhanced-profile";

const ruleLabels: Record<WritingRule, { label: string; description: string }> =
  {
    brackets: {
      label: "Matching brackets",
      description: "Flag unmatched or misnested brackets.",
    },
    quotes: {
      label: "Matching quotes",
      description: "Flag unmatched quotation marks.",
    },
    articles: {
      label: "A / an",
      description: "Suggest the article that matches the next word’s sound.",
    },
    repetition: {
      label: "Repeated words",
      description: "Flag accidental duplicates like “the the”.",
    },
    spacing: {
      label: "Spacing",
      description: "Flag extra spaces and missing spaces after punctuation.",
    },
    capitalization: {
      label: "Sentence capitalization",
      description:
        "Suggest capitals at sentence starts and for standalone “I”.",
    },
    redundancy: {
      label: "Wordy phrases",
      description: "Suggest shorter forms of unambiguous wordy phrases.",
    },
    agreement: {
      label: "Verb agreement",
      description: "Flag verb forms that don’t match their subject.",
    },
    plurals: {
      label: "Acronym plurals",
      description: "Plural acronyms don’t need an apostrophe.",
    },
    confusion: {
      label: "Common mix-ups",
      description: "Flag wording that is a common mix-up.",
    },
  };

function Row({
  id,
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="ai-preference" key={id}>
      <span className="ai-preference-copy">
        <span className="ai-preference-label">
          <span id={`${id}-label`}>{label}</span>
        </span>
        <span id={`${id}-description`} className="ai-preference-description">
          {description}
        </span>
      </span>
      <input
        type="checkbox"
        name={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/**
 * Settings → Writing. Device-local: the same checks as the
 * browser extension, independent word list until a shared dictionary lands.
 */
export function WritingPreferences() {
  const enhanced = useEnhancedConsent();
  const [settings, setSettings] = useState<WritingSettings>(
    defaultWritingSettings,
  );
  const [hydrated, setHydrated] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [newWord, setNewWord] = useState("");
  const [wordError, setWordError] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const profile = resolveWritingLocale(settings.locale);
  const enhancedRules = [
    ...(enhancedWritingProfile(settings.locale)?.rules.values() ?? []),
  ];

  useEffect(() => {
    const refresh = () => {
      setSettings(loadWritingSettings());
      setHydrated(true);
    };
    refresh();
    return subscribeWritingSettings(refresh);
  }, []);

  const change = async (command: unknown) => {
    try {
      setSettings(await changeWritingSettings(command));
      setSaveStatus(
        loadWritingPreferences().persisted
          ? ""
          : "Changes apply in this tab only. They couldn’t be saved on this device.",
      );
    } catch (error) {
      setSaveStatus(
        error instanceof Error ? error.message : "Not saved. Try again.",
      );
      throw error;
    }
  };
  const update = (patch: Parameters<typeof saveWritingSettings>[0]) => {
    void change({ patch }).catch(() => {});
  };

  const addWord = async () => {
    const clean = newWord.trim();
    if (!clean) return;
    const key = dictionaryWordKey(clean);
    if (settings.words.some((entry) => dictionaryWordKey(entry) === key)) {
      setWordError("That word is already in your dictionary.");
      return;
    }
    if (settings.words.length >= personalWordLimit) {
      setWordError("Dictionary full. Remove a word before adding another.");
      return;
    }
    try {
      await change({ addWord: clean });
      setNewWord("");
      setWordError("");
    } catch {
      setWordError(
        "Use letters with optional apostrophes or hyphens, up to 80 characters.",
      );
    }
  };

  return (
    <section
      className="writing-preferences-panel"
      aria-labelledby="writing-heading"
    >
      <header>
        <h2 className="settings-section-heading" id="writing-heading">
          Writing
        </h2>
        <p className="settings-section-description">
          Choose how Grove checks your writing on this device.
        </p>
      </header>
      <WritingLocaleFields
        disabled={!hydrated}
        locale={settings.locale}
        regions={loadWritingPreferences().record.regions}
        onChange={(locale) => {
          if (confirmWritingRegion(locale))
            void change({ patch: { locale }, retireLegacyReaders: true }).catch(
              () => {},
            );
        }}
      />
      <p className="writing-paused-status" role="status">
        {saveStatus ||
          (hydrated && loadWritingPreferences().compatibilityPaused
            ? "Checks paused. Choose a region again after closing older Grove tabs."
            : !profile?.localGrammar
              ? "On-device spelling only. Grammar needs Enhanced grammar and your permission."
              : "Spelling and basic grammar stay on this device. The extension has its own choice.")}
      </p>
      <fieldset className="ai-preference-group">
        <legend>
          <h3>Writing checks</h3>
        </legend>
        <Row
          id="writing-enabled"
          label="Writing assistance"
          description="Turn all writing checks in the web app on or off."
          checked={settings.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        <p className="writing-paused-status" role="status">
          {!settings.enabled
            ? "Checks paused. Your saved choices are kept."
            : "Your text stays on this device for these checks."}
        </p>
        <fieldset
          className="writing-local-options"
          disabled={!settings.enabled}
        >
          <legend className="sr-only">Local writing options</legend>
          <Row
            id="writing-spelling"
            label="Spelling"
            description="Flag misspellings and suggest corrections."
            checked={settings.spelling}
            onChange={(spelling) => update({ spelling })}
          />
          <Row
            id="writing-grammar"
            label={
              profile?.localGrammar
                ? "Basic grammar"
                : "Grammar (enhanced only)"
            }
            description={
              profile?.localGrammar
                ? "Flag common grammar issues."
                : "Grammar runs only through Enhanced grammar, with your permission."
            }
            checked={settings.grammar}
            onChange={(grammar) => update({ grammar })}
          />
          <details className="settings-options">
            <summary>More writing options</summary>
            <Row
              id="writing-automatic"
              label="Check as I type"
              description="Check after a pause in typing. You can still check manually when this is off."
              checked={settings.automatic}
              onChange={(automatic) => update({ automatic })}
            />
            <Row
              id="writing-highlights"
              label="Inline highlights"
              description="Underline issues in the note. Off keeps the accessible issue list."
              checked={settings.highlights}
              onChange={(highlights) => update({ highlights })}
            />
            <div className="ai-preference-group mt-3">
              <button
                type="button"
                className="text-button"
                aria-expanded={advanced}
                onClick={() => setAdvanced(!advanced)}
              >
                {advanced ? "Hide advanced rules" : "Show advanced rules"}
              </button>
              {advanced && (
                <fieldset
                  className="ai-preference-group"
                  disabled={!settings.grammar}
                >
                  <legend>
                    <h3>Grammar rules</h3>
                  </legend>
                  {writingRules
                    .filter(
                      (rule) =>
                        profile?.localGrammar || enhancedRules.includes(rule),
                    )
                    .map((rule) => (
                      <Row
                        key={rule}
                        id={`writing-rule-${rule}`}
                        label={
                          rule === "agreement" && profile?.language !== "en"
                            ? "Agreement"
                            : ruleLabels[rule].label
                        }
                        description={
                          rule === "agreement" && profile?.language !== "en"
                            ? "Check agreement between words through Enhanced grammar."
                            : ruleLabels[rule].description
                        }
                        checked={settings.rules[rule]}
                        onChange={(checked) =>
                          update({ rules: { [rule]: checked } })
                        }
                      />
                    ))}
                </fieldset>
              )}
            </div>
          </details>
        </fieldset>
      </fieldset>
      <fieldset className="ai-preference-group">
        <legend>
          <h3>Enhanced grammar</h3>
        </legend>
        <Row
          id="writing-enhanced"
          label="Enhanced grammar"
          description="Send only the paragraph you check to Grove’s private grammar service for additional suggestions."
          checked={enhanced.preference?.enabled ?? false}
          disabled={
            (!settings.enabled && !enhanced.preference?.enabled) ||
            !enhanced.preference ||
            (!enhanced.preference.available && !enhanced.preference.enabled)
          }
          onChange={(enabled) =>
            void enhanced.refresh({ enabled, automatic: false })
          }
        />
        {enhanced.grant?.enabled && (
          <Row
            id="writing-enhanced-auto"
            label="Automatically check edited paragraphs"
            description="Send the edited paragraph after a typing pause. Leave off to check only when you ask."
            checked={enhanced.grant.automatic}
            disabled={!settings.enabled}
            onChange={(automatic) =>
              void enhanced.refresh({ enabled: true, automatic })
            }
          />
        )}
        {enhanced.preference?.available === false && (
          <p role="status">
            Enhanced grammar is unavailable on this installation. On-device
            checks still work.
          </p>
        )}
        {enhanced.failed && (
          <p role="status">
            Enhanced settings couldn’t be confirmed.{" "}
            <button
              type="button"
              className="text-button"
              onClick={() => void enhanced.refresh()}
            >
              Retry
            </button>
          </p>
        )}
      </fieldset>
      <div className="writing-secondary">
        <details className="settings-options">
          <summary>Personal dictionary</summary>
          <fieldset className="ai-preference-group">
            <p className="ai-preference-description">
              Names, brands and terms this device won’t flag. This list is
              separate from the browser extension’s dictionary.
            </p>
            {settings.words.length > 0 ? (
              <ul className="grove-writing-words">
                {settings.words.map((word) => (
                  <li key={word}>
                    <span>{word}</span>
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`Remove ${word} from dictionary`}
                      onClick={() =>
                        void change({ removeWord: word }).catch(() => {})
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ai-preference-description">No added words yet.</p>
            )}
            <div className="grove-writing-add-word">
              <input
                type="text"
                aria-label="Add a word to the dictionary"
                placeholder="Add a word"
                value={newWord}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  setNewWord(event.target.value);
                  setWordError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addWord();
                  }
                }}
              />
              <button type="button" onClick={addWord}>
                Add word
              </button>
            </div>
            {wordError ? (
              <p className="app-error" role="alert">
                {wordError}
              </p>
            ) : null}
            {settings.words.length > 0 && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  void change({ clearWords: true }).catch(() => {})
                }
              >
                Clear dictionary
              </button>
            )}
          </fieldset>
        </details>
      </div>
    </section>
  );
}

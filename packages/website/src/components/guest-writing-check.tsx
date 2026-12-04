"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  englishMessages,
  writingSettingsSchema,
  type WritingResult,
} from "@lib/shared/writing-settings";
import { openWritingChecker } from "@/lib/writing/harper";
import {
  NATIVE_WRITING_ATTRIBUTE,
  loadWritingPreferences,
  loadWritingSettings,
  subscribeWritingSettings,
  confirmWritingRegion,
  changeWritingSettings,
} from "@/lib/writing/settings";
import { WritingLocaleFields } from "./writing-locale";
import { resolveWritingLocale } from "@lib/shared/writing-locales";

export function GuestWritingCheck() {
  const [text, setText] = useState("");
  // Native edits made before hydration never reached the change handler.
  const adoptDraft = useCallback((input: HTMLTextAreaElement | null) => {
    if (input) setText(input.value);
  }, []);
  const [result, setResult] = useState<WritingResult>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const checker = useRef<ReturnType<typeof openWritingChecker> | null>(null);
  const revision = useRef(0);
  const [settings, setSettings] = useState(() =>
    writingSettingsSchema.parse({}),
  );
  const [preferenceStatus, setPreferenceStatus] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const profile = resolveWritingLocale(settings.locale);
  const localEnabled =
    settings.spelling || (settings.grammar && !!profile?.localGrammar);
  useEffect(() => {
    const refresh = () => {
      revision.current++;
      setSettings(loadWritingSettings());
      setHydrated(true);
      setResult(undefined);
      setBusy(false);
      setError(false);
    };
    refresh();
    const unsubscribe = subscribeWritingSettings(refresh);
    const invalidate = () => {
      revision.current++;
    };
    document.documentElement.setAttribute(NATIVE_WRITING_ATTRIBUTE, "true");
    return () => {
      invalidate();
      unsubscribe();
      checker.current?.dispose();
      checker.current = null;
      document.documentElement.removeAttribute(NATIVE_WRITING_ATTRIBUTE);
    };
  }, []);
  return (
    <form
      className="guest-writing-form ph-no-capture"
      data-private
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          !hydrated ||
          busy ||
          !text.trim() ||
          !settings.enabled ||
          !localEnabled
        )
          return;
        setBusy(true);
        setError(false);
        const request = ++revision.current;
        try {
          checker.current ??= openWritingChecker();
          const checked = await checker.current.check(text, settings);
          if (
            request === revision.current &&
            JSON.stringify(loadWritingSettings()) === JSON.stringify(settings)
          )
            setResult(checked);
        } catch {
          if (request !== revision.current) return;
          checker.current?.dispose();
          checker.current = null;
          setError(true);
        } finally {
          if (request === revision.current) setBusy(false);
        }
      }}
    >
      <WritingLocaleFields
        disabled={!hydrated}
        locale={settings.locale}
        regions={loadWritingPreferences().record.regions}
        onChange={(locale) => {
          if (!confirmWritingRegion(locale)) return;
          void changeWritingSettings({
            patch: { locale },
            retireLegacyReaders: true,
          }).then(
            () =>
              setPreferenceStatus(
                loadWritingPreferences().persisted
                  ? ""
                  : "Changes apply in this tab only. They couldn’t be saved on this device.",
              ),
            () => setPreferenceStatus("Not saved. Try again."),
          );
        }}
      />
      <p className="small" role="status">
        {preferenceStatus ||
          (!settings.enabled
            ? "Checks paused. Resume writing assistance in Writing settings."
            : !localEnabled
              ? "On-device checks are off. Resume spelling in Writing settings."
              : profile?.localGrammar
                ? "Spelling and basic grammar on this device."
                : "Spelling only on this device. No grammar check or upload.")}
      </p>
      <label htmlFor="guest-writing-text">Text to check</label>
      <textarea
        ref={adoptDraft}
        id="guest-writing-text"
        rows={6}
        maxLength={6000}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(event) => {
          revision.current++;
          setBusy(false);
          setText(event.target.value);
          setResult(undefined);
          setError(false);
        }}
      />
      <button
        type="submit"
        className="button-primary"
        disabled={
          !hydrated || !text.trim() || !settings.enabled || !localEnabled
        }
        aria-disabled={busy || undefined}
      >
        {busy ? "Checking…" : "Check writing"}
      </button>
      <p role="status">
        {error
          ? "The writing checker couldn’t load. Try again."
          : result
            ? result.issues.length
              ? `${result.issues.length} ${result.issues.length === 1 ? "issue" : "issues"} found${result.complete ? "." : " in the checked text."}`
              : result.complete
                ? profile?.localGrammar
                  ? "No issues found."
                  : "No spelling issues found."
                : profile?.localGrammar
                  ? "No issues in the checked text."
                  : "No spelling issues in the checked text."
            : ""}
      </p>
      {!!result?.issues.length && (
        <ul aria-label="Writing suggestions">
          {result.issues.map((issue) => (
            <li key={issue.id}>
              <strong>{issueExcerpt(issue, text)}</strong>{" "}
              {englishMessages[issue.message]}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function quoteExcerpt(text: string) {
  const characters = Array.from(text.replace(/\s+/gu, " "));
  return `“${characters.length > 36 ? characters.slice(0, 36).join("") + "…" : characters.join("")}”`;
}

function issueExcerpt(issue: WritingResult["issues"][number], text: string) {
  if (
    issue.rule === "spacing" &&
    /^[,.:;!?]$/.test(issue.original) &&
    issue.replacements.some((value) => value.endsWith(" "))
  ) {
    const next = text.slice(issue.to).match(/^[\p{L}\p{M}]+/u)?.[0];
    if (next) return `Missing space before ${quoteExcerpt(next)}`;
  }
  if (issue.original.trim()) return quoteExcerpt(issue.original.trim());
  // Spacing checks cover either a run of spaces or a zero-length insertion.
  const spaces = issue.original.length;
  const gap =
    spaces === 0
      ? "Missing space"
      : spaces === 1
        ? "Space"
        : `${spaces} spaces`;
  const next = text.slice(issue.to).match(/^[\p{L}\p{M}]+|^\S+/u)?.[0];
  return next ? `${gap} before ${quoteExcerpt(next)}` : gap;
}

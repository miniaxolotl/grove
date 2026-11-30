"use client";
import { useId } from "react";
import {
  writingLocales,
  resolveWritingLocale,
  type WritingLanguage,
  type WritingLocale,
} from "@lib/shared/writing-locales";
import { writingRegionFor } from "@lib/shared/writing-preferences";
export function WritingLocaleFields({
  locale,
  regions,
  onChange,
  disabled = false,
}: {
  locale: WritingLocale | null;
  regions: { en?: unknown; fr?: unknown; de?: unknown };
  onChange(locale: WritingLocale): void;
  disabled?: boolean;
}) {
  const profile = resolveWritingLocale(locale);
  const id = useId();
  return (
    <div className="writing-locale-fields">
      <div className="writing-locale-field">
        <label htmlFor={`${id}-language`}>Writing language</label>
        <select
          id={`${id}-language`}
          value={profile?.language ?? ""}
          disabled={disabled}
          onChange={(event) =>
            onChange(
              writingRegionFor(
                { regions },
                event.target.value as WritingLanguage,
              ),
            )
          }
        >
          {!profile && (
            <option value="" disabled>
              Choose a language
            </option>
          )}
          <option value="en">English</option>
          <option value="fr">French</option>
          <option value="de">German</option>
        </select>
      </div>
      <div className="writing-locale-field">
        <label htmlFor={`${id}-region`}>Region</label>
        <select
          id={`${id}-region`}
          value={locale ?? ""}
          disabled={disabled || !profile}
          onChange={(event) => onChange(event.target.value as WritingLocale)}
        >
          {!profile && (
            <option value="" disabled>
              Choose a region
            </option>
          )}
          {writingLocales
            .filter((entry) => entry.language === profile?.language)
            .map((entry) => (
              <option key={entry.locale} value={entry.locale}>
                {entry.region}
              </option>
            ))}
        </select>
      </div>
    </div>
  );
}

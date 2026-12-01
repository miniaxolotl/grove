import { z } from "zod";
import {
  dictionaryWordKey,
  legacyWritingSettingsSchema,
  personalWordLimit,
  writingPatchSchema,
  writingSettingsSchema,
} from "./writing-settings.ts";
import {
  defaultWritingLocale,
  resolveWritingLocale,
  type WritingLanguage,
} from "./writing-locales.ts";

export const writingControlsSchema = legacyWritingSettingsSchema.omit({
  language: true,
  words: true,
});
const wordsSchema = legacyWritingSettingsSchema.shape.words;
export const writingWordListsSchema = z
  .object({
    en: wordsSchema,
    fr: wordsSchema,
    de: wordsSchema,
  })
  .strict()
  .refine(
    (words) =>
      words.en.length + words.fr.length + words.de.length <= personalWordLimit,
    "Dictionary full. Remove a word before adding another.",
  );

// Reading unknown explicit locales preserves the choice and data, but pauses
// proofing. Only validated canonical locales are accepted by the write command.
export const writingRegionChoicesSchema = z
  .object({
    en: z.unknown().optional(),
    fr: z.unknown().optional(),
    de: z.unknown().optional(),
  })
  .strict()
  .default({});
const recordSchema = z
  .object({
    format: z.literal(2),
    version: z.number().int().nonnegative(),
    locale: z.unknown(),
    regions: writingRegionChoicesSchema,
    controls: writingControlsSchema,
    words: writingWordListsSchema,
  })
  .strict();
export type WritingPreferenceRecord = z.infer<typeof recordSchema>;

export const writingPreferenceChangeSchema = z
  .object({
    patch: writingPatchSchema.omit({ words: true, language: true }).optional(),
    addWord: z.string().min(1).max(80).optional(),
    removeWord: z.string().min(1).max(80).optional(),
    clearWords: z.boolean().optional(),
  })
  .strict();

export function createWritingPreferences(
  legacy: unknown = {},
): WritingPreferenceRecord {
  const {
    language: _language,
    words,
    ...controls
  } = legacyWritingSettingsSchema.parse(legacy);
  return recordSchema.parse({
    format: 2,
    version: 0,
    locale: defaultWritingLocale,
    regions: { en: defaultWritingLocale },
    controls,
    words: { en: words, fr: [], de: [] },
  });
}

export function readWritingPreferences(raw: unknown) {
  return recordSchema.parse(raw);
}

export function writingSettingsFromPreferences(
  record: WritingPreferenceRecord,
) {
  const profile = resolveWritingLocale(record.locale);
  return writingSettingsSchema.parse({
    ...record.controls,
    enabled: record.controls.enabled && !!profile,
    locale: profile?.locale ?? null,
    words: profile ? record.words[profile.language] : [],
  });
}

export function writingRegionFor(
  record: Pick<WritingPreferenceRecord, "regions">,
  language: WritingLanguage,
) {
  const previous = resolveWritingLocale(record.regions[language]);
  return previous?.language === language
    ? previous.locale
    : language === "fr"
      ? "fr-FR"
      : language === "de"
        ? "de-DE"
        : defaultWritingLocale;
}

export function changeWritingPreferences(
  record: WritingPreferenceRecord,
  raw: unknown,
): WritingPreferenceRecord {
  const change = writingPreferenceChangeSchema.parse(raw);
  const { locale: selected, ...patch } = change.patch ?? {};
  const locale = selected ?? record.locale;
  const profile = resolveWritingLocale(locale);
  const words = {
    en: [...record.words.en],
    fr: [...record.words.fr],
    de: [...record.words.de],
  };
  if (change.addWord || change.removeWord || change.clearWords) {
    if (!profile)
      throw new Error(
        "Choose a writing language before changing its dictionary.",
      );
    let list = change.clearWords ? [] : words[profile.language];
    if (change.removeWord)
      list = list.filter(
        (word) =>
          dictionaryWordKey(word) !== dictionaryWordKey(change.removeWord!),
      );
    if (
      change.addWord &&
      !list.some(
        (word) =>
          dictionaryWordKey(word) === dictionaryWordKey(change.addWord!),
      )
    )
      list = [...list, change.addWord];
    words[profile.language] = list;
  }
  return recordSchema.parse({
    ...record,
    version: record.version + 1,
    locale,
    regions:
      selected && profile
        ? { ...record.regions, [profile.language]: selected }
        : record.regions,
    controls: {
      ...record.controls,
      ...patch,
      rules: { ...record.controls.rules, ...patch.rules },
    },
    words,
  });
}

/** A v1 reader cannot display another region; it must stay paused, not check US. */
export function legacyWritingGuard(record: WritingPreferenceRecord) {
  return legacyWritingSettingsSchema.parse({
    ...record.controls,
    language: "en",
    words: record.words.en,
    enabled: record.controls.enabled && record.locale === defaultWritingLocale,
  });
}

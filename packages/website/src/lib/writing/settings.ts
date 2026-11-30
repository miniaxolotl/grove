import {
  writingPatchSchema,
  writingSettingsSchema,
  legacyWritingPatchSchema,
  legacyWritingSettingsSchema,
  type WritingPatch,
  type WritingSettings,
} from "@lib/shared/writing-settings";

export type { WritingPatch, WritingSettings };

/**
 * Device-local writing preferences for the webapp note editor (v1).
 *
 * The engine, rule IDs and defaults are the single shared source in
 * `@lib/shared/writing-core` — the same code the browser extension runs —
 * so both surfaces describe identical checks. Persistence is intentionally
 * local: the personal dictionary has no account store yet, so the extension
 * and the webapp keep independent word lists until a shared dictionary
 * lands. The settings UI says so plainly.
 */
export const NATIVE_WRITING_ATTRIBUTE = "data-grove-native-writing";

const STORAGE_KEY = "grove.writing.settings.v1";
export const WRITING_SETTINGS_EVENT = "grove:writing-settings";

export function defaultWritingSettings(): WritingSettings {
  return writingSettingsSchema.parse({});
}

/** Patch semantics without default inheritance: omitted fields keep saved opt-outs. */
function applyPatch(
  base: WritingSettings,
  patch: WritingPatch,
): WritingSettings {
  const next: WritingSettings = {
    ...base,
    rules: { ...base.rules },
    words: [...base.words],
  };
  if (patch.language !== undefined) next.language = patch.language;
  if (patch.locale !== undefined) next.locale = patch.locale;
  for (const key of [
    "enabled",
    "spelling",
    "grammar",
    "aiRewrites",
    "automatic",
    "highlights",
  ] as const)
    if (patch[key] !== undefined) next[key] = patch[key]!;
  if (patch.rules)
    for (const [rule, value] of Object.entries(patch.rules))
      if (value !== undefined)
        next.rules[rule as keyof typeof next.rules] = value;
  if (patch.words !== undefined) next.words = [...patch.words];
  return writingSettingsSchema.parse(next);
}

export function loadWritingSettings(): WritingSettings {
  const fallback = defaultWritingSettings();
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      ("locale" in parsed ||
        (parsed.language !== undefined && parsed.language !== "en"))
    ) {
      const { locale: _locale, language: _language, ...other } = parsed;
      const recovered = legacyWritingPatchSchema.parse(other);
      return {
        ...applyPatch(fallback, recovered),
        enabled: false,
        locale: null,
      };
    }
    const patch = legacyWritingPatchSchema.parse(parsed);
    return applyPatch(fallback, patch);
  } catch {
    return { ...fallback, enabled: false, locale: null };
  }
}

export function saveWritingSettings(patch: WritingPatch): WritingSettings {
  const validated = writingPatchSchema.parse(patch);
  // Keep the active v1 record strictly readable until the guarded v2 web store
  // is integrated. Never ignore a new locale or write it into an old schema.
  if (validated.locale && validated.locale !== "en-US")
    throw new Error("Writing language selection needs the preference upgrade.");
  const next = applyPatch(loadWritingSettings(), validated);
  if (next.locale !== "en-US")
    throw new Error("Choose a supported writing language and region.");
  const { locale: _locale, ...legacy } = next;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(legacyWritingSettingsSchema.parse(legacy)),
    );
  } catch {
    // Private browsing or quota: keep the in-memory result, stay usable.
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(WRITING_SETTINGS_EVENT));
  return next;
}

export function subscribeWritingSettings(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(WRITING_SETTINGS_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(WRITING_SETTINGS_EVENT, listener);
  };
}

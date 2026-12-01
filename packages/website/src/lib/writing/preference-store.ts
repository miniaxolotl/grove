import {
  changeWritingPreferences,
  createWritingPreferences,
  legacyWritingGuard,
  readWritingPreferences,
  writingSettingsFromPreferences,
  type WritingPreferenceRecord,
} from "@lib/shared/writing-preferences";
import {
  dictionaryWordKey,
  legacyWritingSettingsSchema,
} from "@lib/shared/writing-settings";

export const webWritingKeys = {
  legacy: "grove.writing.settings.v1",
  current: "grove.writing.settings.v2",
  migrated: "grove.writing.settings.migrated-v2",
} as const;
type Storage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};
type Envelope = {
  model: WritingPreferenceRecord;
  guard: ReturnType<typeof legacyWritingSettingsSchema.parse>;
  retired: boolean;
  paused: boolean;
};
export type WebWritingState = ReturnType<WebWritingPreferences["load"]>;

/** Short local writes only. Web Locks serialize cooperating tabs; no lock means
 * honest tab-local preferences, not an unsafe localStorage compare-and-swap. */
export class WebWritingPreferences {
  private temporary?: Envelope;
  private baseline: string | null = null;
  private conflicted = false;
  constructor(
    private storage: () => Storage,
    private exclusive?: <T>(run: () => T | Promise<T>) => Promise<T>,
  ) {}
  private read(): Envelope {
    const storage = this.storage();
    const raw = storage.getItem(webWritingKeys.current);
    if (this.temporary) {
      if (raw !== this.baseline) this.conflicted = true;
      return {
        ...this.temporary,
        paused: this.temporary.paused || this.conflicted,
      };
    }
    this.baseline = raw;
    const legacyRaw = storage.getItem(webWritingKeys.legacy);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        typeof parsed.retired !== "boolean" ||
        typeof parsed.paused !== "boolean" ||
        Object.keys(parsed).some(
          (key) => !["model", "guard", "retired", "paused"].includes(key),
        )
      )
        throw new Error("Invalid writing preferences");
      parsed.guard = legacyWritingSettingsSchema.parse(parsed.guard);
      const model = readWritingPreferences(parsed.model);
      const observed = legacyWritingSettingsSchema.safeParse(
        legacyRaw ? JSON.parse(legacyRaw) : null,
      );
      const changed =
        !observed.success ||
        JSON.stringify(observed.data) !== JSON.stringify(parsed.guard);
      if (changed && observed.success) {
        for (const key of [
          "enabled",
          "spelling",
          "grammar",
          "automatic",
          "highlights",
          "aiRewrites",
        ] as const)
          if (!(key === "enabled" && !parsed.guard.enabled))
            model.controls[key] &&= observed.data[key];
        for (const key of Object.keys(
          model.controls.rules,
        ) as (keyof typeof model.controls.rules)[])
          model.controls.rules[key] &&= observed.data.rules[key];
        const allowed = new Set(observed.data.words.map(dictionaryWordKey));
        model.words.en = model.words.en.filter((word) =>
          allowed.has(dictionaryWordKey(word)),
        );
      }
      return {
        ...parsed,
        model,
        paused:
          parsed.paused ||
          (changed && model.locale !== "en-US") ||
          !observed.success,
      };
    }
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : {};
    const { locale, language, ...rest } = legacy;
    const model = createWritingPreferences({
      ...rest,
      language: language === undefined || language === "en" ? "en" : undefined,
    });
    if (locale !== undefined || (language !== undefined && language !== "en"))
      model.locale = locale ?? language;
    if (storage.getItem(webWritingKeys.migrated))
      model.words = { en: [], fr: [], de: [] };
    return {
      model,
      guard: legacyWritingGuard(model),
      retired: false,
      paused: false,
    };
  }
  load() {
    let envelope: Envelope;
    let available = true;
    try {
      envelope = this.read();
    } catch {
      available = false;
      const model = createWritingPreferences();
      model.locale = null;
      envelope = this.temporary ?? {
        model,
        guard: legacyWritingGuard(model),
        retired: false,
        paused: true,
      };
    }
    const settings = writingSettingsFromPreferences(envelope.model);
    return {
      settings: { ...settings, enabled: settings.enabled && !envelope.paused },
      record: envelope.model,
      compatibilityPaused: envelope.paused,
      legacyRetired: envelope.retired,
      persisted: available && !this.temporary,
    };
  }
  async change(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error("Invalid writing change");
    const command = raw as { retireLegacyReaders?: unknown; patch?: unknown };
    const { retireLegacyReaders, ...change } = command;
    if (retireLegacyReaders !== undefined && retireLegacyReaders !== true)
      throw new Error("Confirm older tabs are closed");
    const run = (locked = false) => {
      const loaded = this.load();
      if (this.conflicted)
        throw new Error(
          "Writing choices changed in another tab. Reload before saving.",
        );
      const model = changeWritingPreferences(loaded.record, change);
      const retired = loaded.legacyRetired || retireLegacyReaders === true;
      if (model.locale !== "en-US" && !retired)
        throw new Error(
          "Close or reload older Grove tabs before choosing a region.",
        );
      const paused =
        loaded.compatibilityPaused &&
        !(
          change.patch &&
          typeof change.patch === "object" &&
          "locale" in change.patch
        );
      const guard = legacyWritingGuard(model);
      guard.enabled &&= !paused;
      const next = { model, guard, retired, paused };
      try {
        const storage = this.storage();
        if (storage.getItem(webWritingKeys.current) !== this.baseline)
          throw new Error("Writing choices changed in another tab");
        if (!locked) throw new Error("No cross-tab lock");
        const write = (key: string, value: unknown) => {
          const serialized = JSON.stringify(value);
          storage.setItem(key, serialized);
          if (storage.getItem(key) !== serialized)
            throw new Error("Save was not confirmed");
        };
        // Old loaded code must be explicitly retired by the user. The guard also
        // keeps subsequently opened v1 clients paused for non-US settings.
        write(webWritingKeys.legacy, guard);
        write(webWritingKeys.current, next);
        write(webWritingKeys.migrated, true);
        if (storage.getItem(webWritingKeys.legacy) !== JSON.stringify(guard))
          throw new Error("An older writer changed settings");
        this.temporary = undefined;
      } catch {
        this.temporary = next;
        try {
          // A later write can fail after our current record was committed. Only
          // adopt that exact record, never a concurrent tab's newer choices.
          const observed = this.storage().getItem(webWritingKeys.current);
          if (observed === JSON.stringify(next)) this.baseline = observed;
        } catch {
          /* Retain the last observed baseline. */
        }
      }
      return this.load();
    };
    if (!this.exclusive) return run();
    let entered = false;
    try {
      return await this.exclusive(() => {
        entered = true;
        return run(true);
      });
    } catch (error) {
      // Never retry a failed command, only a failure before the lock was granted.
      if (entered) throw error;
      return run();
    }
  }
}

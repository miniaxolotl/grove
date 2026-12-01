import { z } from "zod";
import {
  dictionaryWordKey,
  effectiveWritingSettings,
  writingPatchSchema,
  writingSettingsSchema,
  legacyWritingSettingsSchema,
  legacyWritingPatchSchema,
  type WritingSettings,
} from "./core.ts";
import {
  createWritingPreferences,
  changeWritingPreferences,
  readWritingPreferences,
  writingSettingsFromPreferences,
  legacyWritingGuard,
  writingControlsSchema,
  writingWordListsSchema,
  writingRegionChoicesSchema,
} from "@lib/shared/writing-preferences";
import type { Store } from "../oauth.ts";

const originSchema = z
  .string()
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        ["https:", "http:"].includes(url.protocol) &&
        url.origin === value &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  });
const legacyRecordSchema = z
  .object({
    version: z.number().int().nonnegative().default(0),
    settings: legacyWritingSettingsSchema.default(() =>
      legacyWritingSettingsSchema.parse({}),
    ),
    sites: z
      .array(
        z
          .object({
            origin: originSchema,
            enabled: z.boolean(),
            restrictions: legacyWritingPatchSchema
              .omit({ words: true, language: true })
              .default({}),
          })
          .strict(),
      )
      .max(50)
      .default([]),
  })
  .strict();
export const legacyWritingBrowserKey = "writing-browser:en";
export const writingBrowserKey = "writing-browser:v2";
export function normalizeWritingDomain(value: string): string {
  const input = value.trim().replace(/\.$/, "");
  if (
    !input ||
    input.length > 253 ||
    /[\s/@?#%*\\]/.test(input) ||
    (input.includes(":") && !/^\[[\da-f:]+\]$/i.test(input))
  )
    throw new Error(
      "Enter a domain, such as example.com, without a URL or path.",
    );
  const domain = new URL(`https://${input}`).hostname
    .toLowerCase()
    .replace(/\.$/, "");
  if (
    !domain ||
    domain
      .split(".")
      .some(
        (label) =>
          !label ||
          (!domain.startsWith("[") &&
            !/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label)),
      )
  )
    throw new Error("Enter a valid domain.");
  return domain;
}
const domainSchema = z
  .string()
  .max(300)
  .transform((value, context) => {
    try {
      return normalizeWritingDomain(value);
    } catch {
      context.addIssue({
        code: "custom",
        message: "Enter a domain without a URL, port or path.",
      });
      return z.NEVER;
    }
  });
const restrictionsSchema = writingPatchSchema.omit({
  words: true,
  language: true,
  locale: true,
});
const legacyBrowserRecordSchema = z
  .object({
    version: z.number().int().nonnegative().default(0),
    settings: legacyWritingSettingsSchema.default(() =>
      legacyWritingSettingsSchema.parse({}),
    ),
    sites: z
      .array(
        z
          .object({
            domain: domainSchema,
            enabled: z.boolean(),
            restrictions: restrictionsSchema.default({}),
          })
          .strict(),
      )
      .max(200)
      .default([]),
  })
  .strict();
const recordSchema = z
  .object({
    format: z.literal(2),
    version: z.number().int().nonnegative(),
    locale: z.unknown(),
    regions: writingRegionChoicesSchema,
    controls: writingControlsSchema,
    sites: legacyBrowserRecordSchema.shape.sites,
    compatibilityPaused: z.boolean().default(false),
    guard: legacyBrowserRecordSchema,
  })
  .strict();
const wordRecordSchema = z
  .object({
    format: z.literal(2),
    version: z.number().int().nonnegative(),
    words: writingWordListsSchema,
  })
  .strict();
export const configureWritingSchema = z
  .object({
    patch: writingPatchSchema.omit({ words: true, language: true }).optional(),
    addWord: z.string().max(80).optional(),
    removeWord: z.string().max(80).optional(),
    clearWords: z.boolean().optional(),
    removeDomain: domainSchema.optional(),
    site: z
      .object({
        origin: originSchema.optional(),
        domain: domainSchema.optional(),
        enabled: z.boolean(),
        restrictions: writingPatchSchema
          .omit({ words: true, language: true, locale: true })
          .optional(),
      })
      .strict()
      .refine((site) => !!site.origin !== !!site.domain, "Choose one domain.")
      .optional(),
  })
  .strict();
type BrowserRecord = z.infer<typeof recordSchema>;
type WordRecord = z.infer<typeof wordRecordSchema>;
export type WritingPreferences = {
  version: number;
  wordVersion: number;
  settings: WritingSettings;
  sites: BrowserRecord["sites"];
  regions: BrowserRecord["regions"];
  compatibilityPaused: boolean;
};

export function sameWritingPreferences(
  a: WritingPreferences,
  b: WritingPreferences,
) {
  return (
    a.version === b.version &&
    a.wordVersion === b.wordVersion &&
    a.settings.locale === b.settings.locale &&
    // A removed bundle is recreated empty behind its migration tombstone. Its
    // numeric generation can restart, so also bind the actual bounded word list.
    a.settings.words.length === b.settings.words.length &&
    a.settings.words.every((word, index) => word === b.settings.words[index])
  );
}

/** All matching ancestors restrict; a child cannot re-enable a blocked parent. */
export function writingSettingsFor(
  current: WritingPreferences,
  origin: string,
  browserEnabled = true,
) {
  let settings = effectiveWritingSettings(current.settings, {}, browserEnabled);
  try {
    const url = new URL(origin);
    if (!["http:", "https:"].includes(url.protocol))
      return effectiveWritingSettings(settings, {}, false);
    const hostname = normalizeWritingDomain(url.hostname);
    for (const site of current.sites)
      if (
        hostname === site.domain ||
        (!/^[\d.]+$/.test(site.domain) &&
          !site.domain.startsWith("[") &&
          hostname.endsWith(`.${site.domain}`))
      )
        settings = effectiveWritingSettings(
          settings,
          site.restrictions,
          site.enabled,
        );
    return settings;
  } catch {
    return effectiveWritingSettings(settings, {}, false);
  }
}

/** One trusted background owner; all bounded local reads/writes share its lane. */
export class WritingPreferencesStore {
  constructor(
    private storage: Store,
    private apiOrigin: string,
    private legacyRecords?: () => Promise<Record<string, unknown>>,
  ) {}
  private previous = Promise.resolve();
  private serial<T>(operation: () => Promise<T>) {
    const next = this.previous.then(operation);
    this.previous = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  private wordKey(accountId: string | undefined, suffix: string) {
    return `writing-words:${this.apiOrigin}:${accountId ? z.uuid().parse(accountId) : "local"}:${suffix}`;
  }
  private equal(a: unknown, b: unknown) {
    const canonical = (value: unknown) =>
      JSON.stringify(value, (_key, entry) =>
        entry && typeof entry === "object" && !Array.isArray(entry)
          ? Object.fromEntries(
              Object.entries(entry).sort(([left], [right]) =>
                left.localeCompare(right),
              ),
            )
          : entry,
      );
    return canonical(a) === canonical(b);
  }
  private async write(key: string, value: unknown) {
    if (!this.equal(await this.storage.get(key), value))
      await this.storage.set(key, value);
    if (!this.equal(await this.storage.get(key), value))
      throw new Error("Writing settings save was not confirmed. Try again.");
  }
  private model(browser: BrowserRecord, words: WordRecord["words"]) {
    return readWritingPreferences({
      format: 2,
      version: browser.version,
      locale: browser.locale,
      regions: browser.regions,
      controls: browser.controls,
      words,
    });
  }
  private guard(next: BrowserRecord) {
    return legacyBrowserRecordSchema.parse({
      version: next.version,
      settings: {
        ...legacyWritingGuard(this.model(next, { en: [], fr: [], de: [] })),
        enabled:
          next.controls.enabled &&
          next.locale === "en-US" &&
          !next.compatibilityPaused,
      },
      sites: next.sites,
    });
  }
  private async commitBrowser(next: BrowserRecord) {
    const guard = this.guard(next);
    // A verified, strictly v1-readable guard always precedes v2 activation.
    await this.write(legacyWritingBrowserKey, guard);
    const current = recordSchema.parse({ ...next, guard });
    await this.write(writingBrowserKey, current);
    return current;
  }
  private async importBrowser() {
    const saved = await this.storage.get(legacyWritingBrowserKey);
    if (saved !== undefined) return legacyBrowserRecordSchema.parse(saved);
    let settings = writingSettingsSchema.parse({});
    const sites = new Map<string, BrowserRecord["sites"][number]>();
    for (const [key, value] of Object.entries(
      (await this.legacyRecords?.()) ?? {},
    )) {
      if (!key.startsWith("writing:") || !key.endsWith(":en")) continue;
      const parsed = legacyRecordSchema.safeParse(value);
      if (!parsed.success) continue;
      settings = effectiveWritingSettings(settings, parsed.data.settings);
      for (const site of parsed.data.sites) {
        const domain = normalizeWritingDomain(new URL(site.origin).hostname),
          old = sites.get(domain);
        const restrictions = effectiveWritingSettings(
          writingSettingsSchema.parse({}),
          old?.restrictions,
        );
        const {
          language: _language,
          locale: _locale,
          words: _words,
          ...merged
        } = effectiveWritingSettings(restrictions, site.restrictions);
        sites.set(domain, {
          domain,
          enabled: site.enabled && old?.enabled !== false,
          restrictions: merged,
        });
      }
    }
    if (sites.size > 200) settings.enabled = false;
    const {
      locale: _locale,
      language: _language,
      ...legacySettings
    } = settings;
    return legacyBrowserRecordSchema.parse({
      version: 0,
      settings: { ...legacySettings, language: "en", words: [] },
      sites: [...sites.values()].slice(0, 200),
    });
  }
  private async browser(): Promise<BrowserRecord> {
    const saved = await this.storage.get(writingBrowserKey);
    if (saved === undefined) {
      const legacy = await this.importBrowser();
      const model = createWritingPreferences(legacy.settings);
      const { words: _words, ...base } = model;
      return this.commitBrowser(
        recordSchema.parse({
          ...base,
          sites: legacy.sites,
          guard: legacy,
          compatibilityPaused: false,
          version: legacy.version,
        }),
      );
    }
    const current = recordSchema.parse(saved);
    const rawGuard = await this.storage.get(legacyWritingBrowserKey);
    const observed = legacyBrowserRecordSchema.safeParse(rawGuard);
    if (
      observed.success &&
      this.equal(observed.data, current.guard) &&
      this.equal(current.guard, this.guard(current))
    )
      return current;
    const controls = {
      ...current.controls,
      rules: { ...current.controls.rules },
    };
    const sites = [...current.sites];
    if (observed.success) {
      for (const key of [
        "enabled",
        "spelling",
        "grammar",
        "aiRewrites",
        "automatic",
        "highlights",
      ] as const)
        // Our own non-US guard is already Off; do not turn that into a new opt-out.
        if (!(key === "enabled" && current.guard.settings.enabled === false))
          controls[key] &&= observed.data.settings[key];
      for (const rule of Object.keys(
        controls.rules,
      ) as (keyof typeof controls.rules)[])
        controls.rules[rule] &&= observed.data.settings.rules[rule];
      for (const site of observed.data.sites) {
        const index = sites.findIndex((entry) => entry.domain === site.domain);
        if (index < 0) sites.push(site);
        else {
          const before = sites[index];
          const restricted = effectiveWritingSettings(
            writingSettingsSchema.parse({ ...before.restrictions }),
            site.restrictions,
          );
          const {
            language: _language,
            locale: _locale,
            words: _words,
            ...restrictions
          } = restricted;
          sites[index] = {
            domain: site.domain,
            enabled: before.enabled && site.enabled,
            restrictions,
          };
        }
      }
    }
    // Old readers cannot express non-US choices; interference requires reselection.
    return this.commitBrowser(
      recordSchema.parse({
        ...current,
        controls,
        sites,
        version: current.version + 1,
        compatibilityPaused:
          current.compatibilityPaused ||
          current.locale !== "en-US" ||
          !observed.success,
      }),
    );
  }
  private async commitWords(accountId: string | undefined, words: WordRecord) {
    const next = wordRecordSchema.parse(words);
    await this.write(this.wordKey(accountId, "en"), next.words.en);
    await this.write(this.wordKey(accountId, "v2"), next);
    await this.write(this.wordKey(accountId, "migrated-v2"), true);
    return next;
  }
  private async wordRecord(accountId?: string): Promise<WordRecord> {
    const saved = await this.storage.get(this.wordKey(accountId, "v2"));
    const marked = await this.storage.get(
      this.wordKey(accountId, "migrated-v2"),
    );
    if (marked !== undefined && marked !== true)
      throw new Error("Writing dictionary is unavailable.");
    if (saved !== undefined) {
      const current = wordRecordSchema.parse(saved);
      const mirror = await this.storage.get(this.wordKey(accountId, "en"));
      if (mirror !== undefined) {
        const allowed = new Set(
          legacyWritingSettingsSchema.shape.words
            .parse(mirror)
            .map(dictionaryWordKey),
        );
        const words = current.words.en.filter((word) =>
          allowed.has(dictionaryWordKey(word)),
        );
        if (words.length !== current.words.en.length)
          return this.commitWords(accountId, {
            ...current,
            version: current.version + 1,
            words: { ...current.words, en: words },
          });
      }
      await this.write(this.wordKey(accountId, "migrated-v2"), true);
      return current;
    }
    const legacy =
      accountId && !marked
        ? legacyRecordSchema.safeParse(
            await this.storage.get(
              `writing:${this.apiOrigin}:${z.uuid().parse(accountId)}:en`,
            ),
          )
        : undefined;
    const savedEnglish = marked
      ? []
      : await this.storage.get(this.wordKey(accountId, "en"));
    const words =
      savedEnglish ??
      (legacy && legacy.success ? legacy.data.settings.words : []);
    return this.commitWords(
      accountId,
      wordRecordSchema.parse({
        format: 2,
        version: 0,
        words: { en: words, fr: [], de: [] },
      }),
    );
  }
  private state(browser: BrowserRecord, words: WordRecord): WritingPreferences {
    const settings = writingSettingsFromPreferences(
      this.model(browser, words.words),
    );
    return {
      version: browser.version,
      wordVersion: words.version,
      settings: {
        ...settings,
        enabled: settings.enabled && !browser.compatibilityPaused,
        aiRewrites: settings.aiRewrites && settings.language === "en",
      },
      sites: browser.sites,
      regions: browser.regions,
      compatibilityPaused: browser.compatibilityPaused,
    };
  }
  read(accountId?: string) {
    return this.serial(async () =>
      this.state(await this.browser(), await this.wordRecord(accountId)),
    );
  }
  configure(accountId: string | undefined, raw: unknown) {
    return this.serial(async () => {
      const change = configureWritingSchema.parse(raw),
        browser = await this.browser(),
        previousWords = await this.wordRecord(accountId);
      const model = changeWritingPreferences(
        this.model(browser, previousWords.words),
        {
          patch: change.patch,
          addWord: change.addWord,
          removeWord: change.removeWord,
          clearWords: change.clearWords,
        },
      );
      const domain = change.site
        ? (change.site.domain ??
          normalizeWritingDomain(new URL(change.site.origin!).hostname))
        : undefined;
      const oldSite = browser.sites.find((site) => site.domain === domain);
      const sites = change.site
        ? [
            ...browser.sites.filter((site) => site.domain !== domain),
            {
              ...oldSite,
              domain,
              enabled: change.site.enabled,
              restrictions: {
                ...oldSite?.restrictions,
                ...change.site.restrictions,
                rules: {
                  ...oldSite?.restrictions.rules,
                  ...change.site.restrictions?.rules,
                },
              },
            },
          ]
        : browser.sites.filter((site) => site.domain !== change.removeDomain);
      const nextBrowser = recordSchema.parse({
        ...browser,
        version: model.version,
        controls: model.controls,
        locale: model.locale,
        regions: model.regions,
        sites,
        compatibilityPaused: change.patch?.locale
          ? false
          : browser.compatibilityPaused,
      });
      const nextWords = this.equal(model.words, previousWords.words)
        ? previousWords
        : await this.commitWords(accountId, {
            format: 2,
            version: previousWords.version + 1,
            words: model.words,
          });
      return this.state(await this.commitBrowser(nextBrowser), nextWords);
    });
  }
}

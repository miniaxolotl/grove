import { loadNativeSpelling, type NativeSpeller } from "./writing-hunspell.ts";
import {
  dictionaryWordKey,
  projectWritingText,
  type WritingResult,
  type WritingSettings,
} from "./writing-settings.ts";
import { resolveWritingLocale, type WritingLocale } from "./writing-locales.ts";
import { isBundledWritingWord } from "./writing-brands.ts";
import nzSupplement from "../data/writing/en-NZ-supplement.json" with { type: "json" };

const nzWords = new Set(nzSupplement.words);
type NativeFactory = Awaited<ReturnType<typeof loadNativeSpelling>>;
let moduleFactory: Promise<NativeFactory> | undefined;

export type SpellingDictionary = { aff: Uint8Array; dic: Uint8Array };
export type SpellingDictionaryKey =
  | "fr"
  | "de-DE"
  | "de-AT"
  | "de-CH"
  | "en-NZ"
  | "en-ZA";

/** The worker owns this engine. Personal words never enter its mutable dictionary. */
export function createSpellingChecker(
  loadDictionary: (key: SpellingDictionaryKey) => Promise<SpellingDictionary>,
) {
  let active:
    | {
        key: SpellingDictionaryKey;
        speller: NativeSpeller;
        paths: string[];
        factory: NativeFactory;
      }
    | undefined;
  let closed = false;
  let previous = Promise.resolve();
  const release = () => {
    if (!active) return;
    active.speller.dispose();
    for (const path of active.paths) active.factory.unmount(path);
    active = undefined;
  };
  const check = async (
    source: string,
    settings: WritingSettings,
    locale: WritingLocale,
  ): Promise<WritingResult> => {
    if (closed) throw new Error("Local writing checks are unavailable.");
    const profile = resolveWritingLocale(locale);
    const key = profile?.dictionary;
    if (!key)
      throw new Error("Local spelling is unavailable for this language.");
    const checkedTo = Math.min(source.length, 6000);
    const result: WritingResult = {
      language: profile.language,
      issues: [],
      complete: checkedTo === source.length,
      checkedTo,
    };
    if (!settings.enabled || !settings.spelling) return result;
    if (active?.key !== key) {
      release();
      const bytes = await loadDictionary(key);
      if (closed) throw new Error("Local writing checks are unavailable.");
      moduleFactory ??= loadNativeSpelling();
      const native = await moduleFactory;
      if (closed) throw new Error("Local writing checks are unavailable.");
      const paths: string[] = [];
      try {
        paths.push(native.mountBuffer(bytes.aff));
        paths.push(native.mountBuffer(bytes.dic));
        active = {
          key,
          speller: native.create(paths[0], paths[1]),
          paths,
          factory: native,
        };
      } catch (error) {
        for (const path of paths) native.unmount(path);
        throw error;
      }
    }
    const { speller } = active;
    const projection = projectWritingText(source.slice(0, checkedTo));
    const personal = new Set(settings.words.map(dictionaryWordKey));
    const spellings = new Map<string, boolean>();
    const suggestions = new Map<string, string[]>();
    const spell = (word: string) => {
      if (!spellings.has(word)) spellings.set(word, speller.spell(word));
      return spellings.get(word)!;
    };
    const started = performance.now();
    for (const token of projection.text.matchAll(
      /[\p{L}\p{M}]+(?:['’‐‑-][\p{L}\p{M}]+)*/gu,
    )) {
      let from = token.index;
      const to = from + token[0].length;
      // Hunspell calls are synchronous. Yield an honest partial result between
      // tokens instead of unbounded suggestion work across a full draft.
      if (performance.now() - started > 1500) {
        result.complete = false;
        result.checkedTo = from;
        break;
      }
      if (
        (!result.complete && to === checkedTo) ||
        projection.protectedSpans.some(
          (span) => from < span.to && to > span.from,
        )
      )
        continue;
      const originalToken = source.slice(from, to);
      const normalized = originalToken
        .normalize("NFC")
        .replaceAll("’", "'")
        .replace(/[‐‑]/g, "-");
      if (
        normalized.length > 80 ||
        personal.has(dictionaryWordKey(normalized)) ||
        (locale === "en-NZ" && nzWords.has(originalToken.normalize("NFC"))) ||
        isBundledWritingWord(source, from, to, locale) ||
        spell(normalized)
      )
        continue;
      // French elision is orthographic, not a license to run English grammar.
      // Keep the apostrophe/prefix outside a suffix correction's source range.
      const elision =
        profile.language === "fr" &&
        /^(?:[ldjnstmc]|qu|jusqu|lorsqu|puisqu)['’]/iu.exec(originalToken);
      let word = normalized;
      if (elision) {
        from += elision[0].length;
        word = source.slice(from, to).normalize("NFC").replaceAll("’", "'");
        if (
          personal.has(dictionaryWordKey(word)) ||
          isBundledWritingWord(source, from, to, locale) ||
          spell(word)
        )
          continue;
      }
      if (
        profile.language === "en" &&
        /'s$/i.test(word) &&
        personal.has(dictionaryWordKey(word.slice(0, -2)))
      )
        continue;
      const original = source.slice(from, to);
      if (!suggestions.has(word)) suggestions.set(word, speller.suggest(word));
      const replacements = [...new Set(suggestions.get(word)!)]
        .filter(
          (candidate) =>
            candidate !== original &&
            candidate.length <= 120 &&
            !/\p{Cc}/u.test(candidate) &&
            !/\b(?:shit|fuck|cunt)\b/i.test(candidate),
        )
        .slice(0, 3)
        .map((candidate) =>
          original.includes("’") ? candidate.replaceAll("'", "’") : candidate,
        );
      result.issues.push({
        id: `spelling:${from}:${to}`,
        rule: "spelling",
        message: "spelling",
        from,
        to,
        original,
        replacements,
      });
      if (result.issues.length === 50) {
        // The issue bound also stops scanning. Do not claim the remaining
        // draft was checked merely because it fits the character window.
        if (to < checkedTo) {
          result.complete = false;
          result.checkedTo = to;
        }
        break;
      }
    }
    return result;
  };
  return {
    check(source: string, settings: WritingSettings, locale: WritingLocale) {
      const next = previous.then(() => check(source, settings, locale));
      previous = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    dispose() {
      closed = true;
      release();
    },
  };
}

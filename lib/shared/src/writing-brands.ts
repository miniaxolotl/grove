import {
  defaultWritingLocale,
  resolveWritingLocale,
  type WritingLocale,
} from "./writing-locales.ts";

// Canonical product names, not popularity rankings or a personal dictionary.
// Only exact spelling findings may be suppressed; grammar/capitalization still
// belongs to the engine. No ordinary-noun inflection or case folding here.
const entries = [
  ["GitHub", "https://github.com/"],
  ["GitLab", "https://about.gitlab.com/"],
  ["ChatGPT", "https://openai.com/chatgpt/"],
  ["OpenAI", "https://openai.com/"],
  ["PostgreSQL", "https://www.postgresql.org/"],
  ["TypeScript", "https://www.typescriptlang.org/"],
  ["Shopify", "https://www.shopify.com/"],
  ["Figma", "https://www.figma.com/"],
  ["Excalidraw", "https://excalidraw.com/"],
  ["Canva", "https://www.canva.com/"],
  ["ClickUp", "https://clickup.com/"],
  ["Supabase", "https://supabase.com/"],
] as const;

export const bundledWritingVocabulary = Object.freeze(
  entries.map(([word, source]) =>
    Object.freeze({ word, source, englishPossessive: true }),
  ),
);
const exact = new Set<string>(entries.map(([word]) => word));
const joinedBefore = /[\p{L}\p{M}\p{N}_'’\p{Pd}]$/u;
const joinedAfter = /^[\p{L}\p{M}\p{N}_'’\p{Pd}]/u;

export function isBundledWritingWord(
  source: string,
  from: number,
  to: number,
  locale: WritingLocale = defaultWritingLocale,
): boolean {
  const frenchElision =
    resolveWritingLocale(locale)?.language === "fr" &&
    /(?:^|[^\p{L}\p{M}\p{N}_'’\p{Pd}])(?:[ldjnstmc]|qu|jusqu|lorsqu|puisqu)['’]$/iu.test(
      source.slice(0, from),
    );
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to <= from ||
    to > source.length ||
    (!frenchElision &&
      joinedBefore.test(source.slice(Math.max(0, from - 2), from))) ||
    joinedAfter.test(source.slice(to, to + 2))
  )
    return false;
  const word = source.slice(from, to);
  if (exact.has(word)) return true;
  return (
    resolveWritingLocale(locale)?.language === "en" &&
    /['’]s$/.test(word) &&
    exact.has(word.slice(0, -2))
  );
}

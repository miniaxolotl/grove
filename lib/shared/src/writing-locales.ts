// Coverage targets, not a list of release-qualified UI choices. Keep engine
// identifiers separate: a missing native dialect must never become a US alias.
const targets = [
  ["en-US", "en", "United States", "American"],
  ["en-CA", "en", "Canada", "Canadian"],
  ["en-GB", "en", "United Kingdom", "British"],
  ["en-AU", "en", "Australia", "Australian"],
  ["en-NZ", "en", "New Zealand", null],
  ["en-ZA", "en", "South Africa", null],
  ["fr-FR", "fr", "France", null],
  ["fr-CA", "fr", "Canada", null],
  ["fr-BE", "fr", "Belgium", null],
  ["fr-CH", "fr", "Switzerland", null],
  ["de-DE", "de", "Germany", null],
  ["de-AT", "de", "Austria", null],
  ["de-CH", "de", "Switzerland", null],
] as const;

export type WritingLocale = (typeof targets)[number][0];
export type WritingLanguage = (typeof targets)[number][1];
export const defaultWritingLocale = "en-US" satisfies WritingLocale;
export const writingLocales = Object.freeze(
  targets.map(([locale, language, region, harperDialect]) =>
    Object.freeze({
      locale,
      language,
      languageName: { en: "English", fr: "French", de: "German" }[language],
      region,
      harperDialect,
      dictionary:
        language === "fr"
          ? ("fr" as const)
          : locale === "de-DE" ||
              locale === "de-AT" ||
              locale === "de-CH" ||
              locale === "en-NZ" ||
              locale === "en-ZA"
            ? locale
            : null,
      localSpelling: true,
      localGrammar: harperDialect !== null,
    }),
  ),
);

/** No default here: only the legacy settings boundary may infer US English. */
export function resolveWritingLocale(value: unknown) {
  return writingLocales.find((entry) => entry.locale === value);
}

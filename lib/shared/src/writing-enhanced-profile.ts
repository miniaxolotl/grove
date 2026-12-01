import {
  resolveWritingLocale,
  defaultWritingLocale,
} from "./writing-locales.ts";
import type { WritingRule } from "./writing-settings.ts";

// Reviewed LT 6.8 rules only. No categories, remote rules or regional exclusions
// are overridden. In particular, Canadian/Belgian/Swiss French DOUBLER_UNE_CLASSE
// stays disabled. These are bounded additional checks, not full grammar coverage.
export function enhancedWritingProfile(locale: unknown = defaultWritingLocale) {
  const profile = resolveWritingLocale(locale);
  if (!profile) return null;
  const rules = new Map<string, WritingRule | "spelling">();
  if (profile.language === "en") {
    for (const id of [
      "YOUR_YOU_2",
      "WHO_S_NN_VB",
      "ITS_TO_IT_S",
      "IT_IS",
      "FEWER_LESS",
    ])
      rules.set(id, "confusion");
    rules.set("BETWEEN_YOU_AND_I", "agreement");
    rules.set(
      `MORFOLOGIK_RULE_${profile.locale.replace("-", "_").toUpperCase()}`,
      "spelling",
    );
  } else if (profile.language === "fr") {
    rules.set("FR_SPELLING_RULE", "spelling");
    rules.set("ILS_ONT", "agreement");
  } else {
    rules.set(
      profile.locale === "de-CH"
        ? "SWISS_GERMAN_SPELLER_RULE"
        : profile.locale === "de-AT"
          ? "AUSTRIAN_GERMAN_SPELLER_RULE"
          : "GERMAN_SPELLER_RULE",
      "spelling",
    );
    rules.set("DE_AGREEMENT", "agreement");
  }
  return { ...profile, rules };
}

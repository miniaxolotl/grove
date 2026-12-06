import assert from "node:assert/strict";
import { test } from "node:test";
import { proofingCheckSchema } from "../../lib/shared/src/proofing-contract.ts";
import { writingLocales } from "../../lib/shared/src/writing-locales.ts";
import { languageTool } from "../../packages/api/src/proofing.ts";
import { writingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";
const rules = { ...writingSettingsSchema.parse({}).rules, spelling: true };

test("enhanced locales are explicit, strict and never become US aliases", () => {
  assert.throws(() =>
    proofingCheckSchema.parse({
      text: "Bonjour.",
      revision: 0,
      rules,
      locale: "fr-UNKNOWN",
    }),
  );
  for (const { locale } of writingLocales)
    assert.equal(
      proofingCheckSchema.parse({
        text: "Bonjour.",
        revision: 0,
        rules,
        locale,
      }).locale,
      locale,
    );
});

test("private requests enable and accept only the selected locale's reviewed rules", async () => {
  const original = globalThis.fetch;
  try {
    for (const { locale, language } of writingLocales) {
      const spelling =
        language === "fr"
          ? "FR_SPELLING_RULE"
          : locale === "de-DE"
            ? "GERMAN_SPELLER_RULE"
            : locale === "de-AT"
              ? "AUSTRIAN_GERMAN_SPELLER_RULE"
              : locale === "de-CH"
                ? "SWISS_GERMAN_SPELLER_RULE"
                : `MORFOLOGIK_RULE_${locale.replace("-", "_").toUpperCase()}`;
      const grammar =
        language === "fr"
          ? "ILS_ONT"
          : language === "de"
            ? "DE_AGREEMENT"
            : "BETWEEN_YOU_AND_I";
      globalThis.fetch = async (_url, init) => {
        const body = init!.body as URLSearchParams;
        assert.equal(body.get("language"), locale);
        assert.equal(body.get("enabledOnly"), "true");
        assert.ok(body.get("enabledRules")!.split(",").includes(spelling));
        assert.ok(body.get("enabledRules")!.split(",").includes(grammar));
        assert.ok(!body.get("enabledRules")!.includes("DOUBLER_UNE_CLASSE"));
        return Response.json({
          matches: [
            spelling,
            grammar,
            "UNREVIEWED_RULE",
            ...(locale !== "en-US" ? ["MORFOLOGIK_RULE_EN_US"] : []),
          ].map((id) => ({
            rule: { id },
            offset: 0,
            length: 4,
            replacements: [{ value: "fixed" }],
          })),
        });
      };
      const result = await languageTool("http://localhost")(
        { text: "typo", revision: 1, locale, rules },
        new AbortController().signal,
      );
      assert.deepEqual(
        result.issues.map((issue) => issue.rule),
        ["spelling", "agreement"],
      );
      assert.equal(result.issues[1].message, "agreement");
      const explained = await languageTool("http://localhost")(
        { text: "typo", revision: 1, locale, rules },
        new AbortController().signal,
        true,
      );
      assert.equal(
        explained.issues[1].message,
        language === "en" ? "objectPronoun" : "agreement",
      );
    }
  } finally {
    globalThis.fetch = original;
  }
});

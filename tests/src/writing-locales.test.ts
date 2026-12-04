import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "../../lib/shared/src/writing-core.ts";
import { checker } from "./fixtures/harper-checker.ts";

test("one lightweight locale registry distinguishes native engines from regional targets", () => {
  const registry = core.writingLocales;
  assert.deepEqual(
    registry.map((entry) => entry.locale),
    [
      "en-US",
      "en-CA",
      "en-GB",
      "en-AU",
      "en-NZ",
      "en-ZA",
      "fr-FR",
      "fr-CA",
      "fr-BE",
      "fr-CH",
      "de-DE",
      "de-AT",
      "de-CH",
    ],
  );
  assert.equal(core.resolveWritingLocale("fr-CA")?.language, "fr");
  assert.equal(core.resolveWritingLocale("de-CH")?.harperDialect, null);
  assert.equal(core.resolveWritingLocale("en-NZ")?.harperDialect, null);
  assert.ok(Object.isFrozen(registry));
});

test("unknown explicit locales never silently resolve to American English", () => {
  const resolve = core.resolveWritingLocale;
  assert.equal(resolve("en-US")?.language, "en");
  assert.equal(resolve("fr-CA")?.language, "fr");
  for (const invalid of [undefined, null, "en", "en_US", "fr", "xx-XX", "", {}])
    assert.equal(resolve(invalid), undefined);
});

const defaults = core.writingSettingsSchema.parse({});
const checkLocale = (text: string, locale: string) =>
  Reflect.apply(checker.check, checker, [text, defaults, locale]) as ReturnType<
    typeof checker.check
  >;

test("native English dialects accept their regional spellings through the real slim engine", async () => {
  for (const locale of ["en-CA", "en-GB", "en-AU"]) {
    const text = "The colour of the centre is grey.";
    assert.deepEqual((await checkLocale(text, locale)).issues, [], locale);
  }
  assert.deepEqual(
    (await checkLocale("The color of the center is gray.", "en-US")).issues,
    [],
  );
});

test("switching dialect reapplies custom rules and note vocabulary without leaking personal words", async () => {
  for (const locale of ["en-GB", "en-AU", "en-CA", "en-US", "en-GB", "en-US"]) {
    const text = "We reviewed all of the notes.";
    const result = await checkLocale(text, locale);
    assert.ok(
      result.issues.some((issue) =>
        issue.replacements.some(
          (replacement) =>
            core.applyWritingEdit(text, issue, replacement) ===
            "We reviewed all the notes.",
        ),
      ),
      locale,
    );
    assert.deepEqual(
      (await checkLocale("The webhook and toolchain work.", locale)).issues,
      [],
      locale,
    );
  }
  assert.deepEqual(
    (await checker.check("Flibbertix", { ...defaults, words: ["Flibbertix"] }))
      .issues,
    [],
  );
  assert.ok((await checkLocale("Flibbertix", "en-GB")).issues.length > 0);
});

test("the English engine refuses unqualified languages and regional aliases", async () => {
  await assert.rejects(
    checker.check(
      "Bonjour.",
      core.writingSettingsSchema.parse({ locale: "fr-CA" }),
    ),
    /unavailable/i,
  );
  for (const locale of [
    "fr-CA",
    "de-CH",
    "en-NZ",
    "en-ZA",
    "en-IN",
    "en-IE",
    "bad",
  ])
    await assert.rejects(
      checkLocale("This is text.", locale),
      /unavailable/i,
      locale,
    );
});

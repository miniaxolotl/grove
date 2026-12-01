import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "../../lib/shared/src/writing-core.ts";
import * as model from "../../lib/shared/src/writing-preferences.ts";
import { configureWritingSchema } from "../../packages/browser-extension/src/writing/preferences.ts";

test("settings derive their family from one explicit locale and patches inherit no locale", () => {
  const old = core.writingSettingsSchema.parse({
    language: "en",
    spelling: false,
  });
  assert.equal(Reflect.get(old, "locale"), "en-US");
  assert.equal(old.spelling, false);
  const french = core.writingSettingsSchema.parse({ locale: "fr-CA" });
  assert.equal(french.language, "fr");
  assert.deepEqual(core.writingPatchSchema.parse({}), {});
  assert.throws(() => core.writingSettingsSchema.parse({ locale: "xx-YY" }));
  assert.throws(() =>
    core.writingSettingsSchema.parse({ locale: "fr-CA", language: "en" }),
  );
  assert.throws(() =>
    configureWritingSchema.parse({
      site: {
        domain: "example.com",
        enabled: true,
        restrictions: { locale: "fr-CA" },
      },
    }),
  );
});

test("versioned records retain independent language words, last regions and opt-outs", () => {
  let state = model.createWritingPreferences({
    enabled: false,
    spelling: false,
    rules: { quotes: false },
    words: ["Axolotl"],
  });
  assert.equal(state.format, 2);
  assert.equal(state.locale, "en-US");
  state = model.changeWritingPreferences(state, {
    patch: { locale: "fr-CA" },
    addWord: "Orvet",
  });
  assert.equal(state.controls.enabled, false);
  assert.equal(state.controls.spelling, false);
  assert.equal(state.controls.rules.quotes, false);
  assert.deepEqual(model.writingSettingsFromPreferences(state).words, [
    "Orvet",
  ]);
  state = model.changeWritingPreferences(state, {
    patch: { locale: "de-CH" },
    addWord: "Quuxnote",
  });
  state = model.changeWritingPreferences(state, { patch: { locale: "en-GB" } });
  assert.deepEqual(model.writingSettingsFromPreferences(state).words, [
    "Axolotl",
  ]);
  assert.equal(model.writingRegionFor(state, "fr"), "fr-CA");
  assert.equal(model.writingRegionFor(state, "de"), "de-CH");
  assert.equal(model.writingRegionFor(state, "en"), "en-GB");
  const guard = model.legacyWritingGuard(state);
  assert.equal(guard.enabled, false);
  assert.deepEqual(guard.words, ["Axolotl"]);
  assert.ok(!("locale" in guard));
  state = model.changeWritingPreferences(state, {
    patch: { locale: "fr-CA" },
    clearWords: true,
  });
  assert.deepEqual(state.words, { en: ["Axolotl"], fr: [], de: ["Quuxnote"] });
  const recovered = model.readWritingPreferences({
    ...state,
    locale: "fr-UNKNOWN",
    regions: { en: "fr-CA", fr: "fr-BE", de: null },
  });
  const paused = model.writingSettingsFromPreferences(recovered);
  assert.equal(paused.enabled, false);
  assert.equal(paused.locale, null);
  assert.equal(recovered.locale, "fr-UNKNOWN");
  assert.deepEqual(recovered.words, state.words);
  assert.equal(model.writingRegionFor(recovered, "en"), "en-US");
  assert.equal(model.writingRegionFor(recovered, "fr"), "fr-BE");
});

test("all language dictionaries share the existing word allowance", () => {
  const words = Array.from(
    { length: 1000 },
    (_, index) =>
      `Word${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + (Math.floor(index / 26) % 26))}${String.fromCharCode(97 + Math.floor(index / 676))}`,
  );
  let state = model.createWritingPreferences({ words });
  assert.throws(
    () =>
      model.changeWritingPreferences(state, {
        patch: { locale: "fr-FR" },
        addWord: "Orvet",
      }),
    /dictionary|word/i,
  );
  state = model.changeWritingPreferences(state, { removeWord: words[0] });
  state = model.changeWritingPreferences(state, {
    patch: { locale: "fr-FR" },
    addWord: "Orvet",
  });
  assert.equal(state.words.en.length, 999);
  assert.deepEqual(state.words.fr, ["Orvet"]);
  assert.throws(() =>
    model.changeWritingPreferences(state, { patch: { locale: "fr" } }),
  );
});

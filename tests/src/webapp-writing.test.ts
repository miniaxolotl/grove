import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyWritingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";

/**
 * Webapp writing shares one engine with the extension — no forked rules,
 * schemas or defaults. These guards fail if the two surfaces drift apart.
 */
test("webapp and extension resolve the same writing engine", async (t) => {
  const shared = await import("../../lib/shared/src/writing-settings.ts");
  const extension =
    await import("../../packages/browser-extension/src/writing/core.ts");
  await t.test("identical rule registry", () => {
    assert.deepEqual([...shared.writingRules], [...extension.writingRules]);
  });
  await t.test("identical defaults", () => {
    assert.deepEqual(
      shared.writingSettingsSchema.parse({}),
      extension.writingSettingsSchema.parse({}),
    );
  });
  await t.test("identical precedence", () => {
    const base = shared.writingSettingsSchema.parse({});
    const patch = { spelling: false, rules: { articles: false } } as const;
    assert.deepEqual(
      shared.effectiveWritingSettings(base, patch, true),
      extension.effectiveWritingSettings(base, patch, true),
    );
  });
});

test("webapp writing settings expose shared defaults without a browser window", async () => {
  const settings =
    await import("../../packages/website/src/lib/writing/settings.ts");
  const defaults = settings.defaultWritingSettings();
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.automatic, true);
  // No window in this runner: load falls back to defaults without throwing.
  assert.deepEqual(settings.loadWritingSettings(), defaults);
  assert.equal(settings.NATIVE_WRITING_ATTRIBUTE, "data-grove-native-writing");
  assert.equal(typeof settings.subscribeWritingSettings, "function");
});

test("web v1 saves remain readable by old tabs and reject un-migrated locale writes", async () => {
  const settings =
    await import("../../packages/website/src/lib/writing/settings.ts");
  const oldWindow = Reflect.get(globalThis, "window");
  const oldStorage = Reflect.get(globalThis, "localStorage");
  const values = new Map<string, string>();
  Reflect.set(globalThis, "window", { dispatchEvent() {} });
  Reflect.set(globalThis, "localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  try {
    settings.saveWritingSettings({ enabled: false });
    const saved = JSON.parse(values.get("grove.writing.settings.v1")!);
    assert.equal(legacyWritingSettingsSchema.parse(saved).enabled, false);
    assert.throws(
      () => settings.saveWritingSettings({ locale: "fr-CA" }),
      /language|region|upgrade/i,
    );
    values.set(
      "grove.writing.settings.v1",
      JSON.stringify({
        ...saved,
        locale: "fr-UNKNOWN",
        enabled: true,
        words: ["Axolotl"],
      }),
    );
    const paused = settings.loadWritingSettings();
    assert.equal(paused.enabled, false);
    assert.equal(paused.locale, null);
    assert.deepEqual(paused.words, ["Axolotl"]);
  } finally {
    Reflect.set(globalThis, "window", oldWindow);
    Reflect.set(globalThis, "localStorage", oldStorage);
  }
});

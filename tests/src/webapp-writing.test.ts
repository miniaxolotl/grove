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

test("web guards remain readable by old tabs and invalid saved locales pause", async () => {
  const settings =
    await import("../../packages/website/src/lib/writing/settings.ts");
  const oldWindow = Reflect.get(globalThis, "window");
  const oldStorage = Reflect.get(globalThis, "localStorage");
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      locks: { request: async (_name: string, run: () => unknown) => run() },
    },
  });
  const values = new Map<string, string>();
  Reflect.set(globalThis, "window", { dispatchEvent() {} });
  Reflect.set(globalThis, "localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  try {
    await settings.saveWritingSettings({ enabled: false });
    const saved = JSON.parse(values.get("grove.writing.settings.v1")!);
    assert.equal(legacyWritingSettingsSchema.parse(saved).enabled, false);
    await assert.rejects(
      () => settings.saveWritingSettings({ locale: "fr-CA" }),
      /older|tabs/i,
    );
    values.set(
      "grove.writing.settings.v2",
      JSON.stringify({
        ...JSON.parse(values.get("grove.writing.settings.v2")!),
        model: {
          ...JSON.parse(values.get("grove.writing.settings.v2")!).model,
          locale: "fr-UNKNOWN",
          words: { en: ["Axolotl"], fr: [], de: [] },
        },
      }),
    );
    const paused = settings.loadWritingSettings();
    assert.equal(paused.enabled, false);
    assert.equal(paused.locale, null);
    assert.deepEqual(settings.loadWritingPreferences().record.words.en, [
      "Axolotl",
    ]);
  } finally {
    Reflect.set(globalThis, "window", oldWindow);
    Reflect.set(globalThis, "localStorage", oldStorage);
    if (oldNavigator)
      Object.defineProperty(globalThis, "navigator", oldNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});

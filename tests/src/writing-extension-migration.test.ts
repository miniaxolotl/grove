import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WritingPreferencesStore,
  sameWritingPreferences,
} from "../../packages/browser-extension/src/writing/preferences.ts";
import { legacyWritingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";

const origin = "https://api.example.com";
const account = "00000000-0000-4000-a000-000000000001";
const oldKey = "writing-browser:en";
const newKey = "writing-browser:v2";
const englishKey = `writing-words:${origin}:${account}:en`;

function createFixture(reorder = false) {
  const values = new Map<string, unknown>([
    [
      oldKey,
      {
        version: 9,
        settings: legacyWritingSettingsSchema.parse({ spelling: false }),
        sites: [{ domain: "example.com", enabled: false, restrictions: {} }],
      },
    ],
    [englishKey, ["Axolotl"]],
  ]);
  const writes: string[] = [];
  let failAt = -1;
  const store = () =>
    new WritingPreferencesStore(
      {
        get: async (key) => {
          const value = values.get(key);
          return reorder && value !== undefined
            ? JSON.parse(
                JSON.stringify(value, (_key, entry) =>
                  entry && typeof entry === "object" && !Array.isArray(entry)
                    ? Object.fromEntries(
                        Object.entries(entry).sort(([a], [b]) =>
                          a.localeCompare(b),
                        ),
                      )
                    : entry,
                ),
              )
            : structuredClone(value);
        },
        set: async (key, value) => {
          writes.push(key);
          if (writes.length === failAt)
            throw new Error("fixture write failure");
          values.set(key, structuredClone(value));
        },
        remove: async (key) => {
          values.delete(key);
        },
      },
      origin,
    );
  return {
    values,
    writes,
    store,
    failAfter(count: number) {
      failAt = writes.length + count;
    },
  };
}

test("extension upgrades keep English keys and restore separate language dictionaries", async () => {
  const fixture = createFixture();
  let store = fixture.store();
  await store.read(account);
  assert.ok(fixture.values.has(newKey), "a versioned record is required");
  await store.configure(account, {
    patch: { locale: "fr-CA" },
    addWord: "Orvet",
  });
  await store.configure(account, {
    patch: { locale: "de-CH" },
    addWord: "Quuxnote",
  });
  store = fixture.store();
  const german = await store.read(account);
  assert.equal(german.settings.locale, "de-CH");
  assert.equal(german.settings.language, "de");
  assert.equal(german.settings.spelling, false);
  assert.equal(german.sites[0].enabled, false);
  assert.deepEqual(german.settings.words, ["Quuxnote"]);
  assert.deepEqual(
    (await store.configure(account, { patch: { locale: "fr-CA" } })).settings
      .words,
    ["Orvet"],
  );
  assert.deepEqual(
    (await store.configure(account, { patch: { locale: "en-GB" } })).settings
      .words,
    ["Axolotl"],
  );
  assert.deepEqual(fixture.values.get(englishKey), ["Axolotl"]);
  assert.deepEqual((await store.read()).settings.words, []);
  const guard = fixture.values.get(oldKey) as { settings: unknown };
  assert.equal(
    legacyWritingSettingsSchema.parse(guard.settings).enabled,
    false,
  );
});

test("every interrupted language activation leaves legacy proofing paused", async () => {
  for (const boundary of [1, 2]) {
    const fixture = createFixture();
    const store = fixture.store();
    await store.read(account);
    fixture.failAfter(boundary);
    await assert.rejects(
      store.configure(account, { patch: { locale: "fr-CA" } }),
    );
    const record = fixture.values.get(newKey) as { locale?: string };
    assert.ok(record, "migration record must exist before activation");
    const guard = fixture.values.get(oldKey) as {
      settings: { enabled?: boolean };
    };
    assert.ok(record.locale !== "fr-CA" || guard.settings.enabled === false);
    const reopened = await fixture.store().read(account);
    assert.ok(
      reopened.settings.locale === "en-US" ||
        reopened.settings.enabled === false,
    );
  }
});

test("completed migration and empty tombstones outrank retained old word records", async () => {
  const fixture = createFixture();
  const store = fixture.store();
  await store.configure(account, { clearWords: true });
  fixture.values.set(`writing:${origin}:${account}:en`, {
    version: 3,
    settings: legacyWritingSettingsSchema.parse({ words: ["Staleword"] }),
    sites: [],
  });
  assert.deepEqual((await fixture.store().read(account)).settings.words, []);
  assert.ok(fixture.values.has(`writing-words:${origin}:${account}:v2`));
  fixture.values.delete(`writing-words:${origin}:${account}:v2`);
  fixture.values.set(englishKey, ["Staleword"]);
  assert.deepEqual((await fixture.store().read(account)).settings.words, []);
});

test("concurrent bounded writes keep words and restrictive older settings", async () => {
  const fixture = createFixture();
  const store = fixture.store();
  await store.read(account);
  await Promise.all(
    ["Firstword", "Secondword", "Thirdword"].map((addWord) =>
      store.configure(account, { addWord }),
    ),
  );
  assert.deepEqual((await store.read(account)).settings.words, [
    "Axolotl",
    "Firstword",
    "Secondword",
    "Thirdword",
  ]);
  await store.configure(account, { patch: { locale: "fr-CA" } });
  const guard = fixture.values.get(oldKey) as {
    settings: Record<string, unknown>;
  };
  fixture.values.set(oldKey, {
    ...guard,
    settings: { ...guard.settings, enabled: true, grammar: false },
  });
  const paused = await store.read(account);
  assert.equal(paused.settings.locale, "fr-CA");
  assert.equal(paused.settings.enabled, false);
  assert.equal(paused.settings.grammar, false);
  assert.equal(Reflect.get(paused, "compatibilityPaused"), true);
});

test("unknown saved locales preserve words and pause both generations", async () => {
  const fixture = createFixture();
  await fixture.store().read(account);
  const record = fixture.values.get(newKey) as Record<string, unknown>;
  fixture.values.set(newKey, { ...record, locale: "fr-UNKNOWN" });
  const paused = await fixture.store().read(account);
  assert.equal(paused.settings.locale, null);
  assert.equal(paused.settings.enabled, false);
  assert.deepEqual(fixture.values.get(englishKey), ["Axolotl"]);
  const guard = fixture.values.get(oldKey) as {
    settings: { enabled: boolean };
  };
  assert.equal(guard.settings.enabled, false);
});

test("a partial word commit changes the result fence even without a browser-version commit", async () => {
  const fixture = createFixture();
  const store = fixture.store();
  const before = await store.read(account);
  fixture.failAfter(3);
  await assert.rejects(store.configure(account, { addWord: "Secondword" }));
  const after = await fixture.store().read(account);
  assert.equal(before.version, after.version);
  assert.notEqual(before.wordVersion, after.wordVersion);
  assert.equal(sameWritingPreferences(before, after), false);
  assert.deepEqual(after.settings.words, ["Axolotl", "Secondword"]);
});

test("clearing English during an interrupted write never falls back to stale words", async () => {
  const fixture = createFixture();
  const store = fixture.store();
  await store.read(account);
  fixture.failAfter(2);
  await assert.rejects(store.configure(account, { clearWords: true }));
  const after = await fixture.store().read(account);
  assert.deepEqual(after.settings.words, []);
});

test("storage readback may reorder object keys without changing settings", async () => {
  const fixture = createFixture(true);
  const result = await fixture.store().read(account);
  assert.equal(result.settings.locale, "en-US");
  assert.deepEqual(result.settings.words, ["Axolotl"]);
});

test("a removed migrated bundle cannot reuse an old result fence", async () => {
  const fixture = createFixture();
  const before = await fixture.store().read(account);
  fixture.values.delete(`writing-words:${origin}:${account}:v2`);
  const after = await fixture.store().read(account);
  assert.deepEqual(after.settings.words, []);
  assert.equal(before.version, after.version);
  assert.equal(before.wordVersion, after.wordVersion);
  assert.equal(sameWritingPreferences(before, after), false);
});

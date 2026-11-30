import assert from "node:assert/strict";
import { test } from "node:test";
import * as storeModule from "../../packages/website/src/lib/writing/preference-store.ts";
import { legacyWritingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";

function fixture() {
  const values = new Map<string, string>();
  let writes = 0;
  let failAt = -1;
  let tail = Promise.resolve();
  const exclusive = <T>(run: () => T | Promise<T>) => {
    const next = tail.then(run);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (++writes === failAt) throw new Error("quota");
      values.set(key, value);
    },
  };
  const open = () =>
    new storeModule.WebWritingPreferences(() => storage, exclusive);
  return {
    values,
    open,
    failNext: (offset = 1) => {
      failAt = writes + offset;
    },
  };
}

test("web upgrades preserve opt-outs and words and require explicit legacy-tab retirement", async () => {
  const f = fixture();
  f.values.set(
    "grove.writing.settings.v1",
    JSON.stringify(
      legacyWritingSettingsSchema.parse({
        spelling: false,
        words: ["Axolotl"],
      }),
    ),
  );
  const store = f.open();
  await assert.rejects(
    store.change({ patch: { locale: "fr-CA" } }),
    /older|tabs/i,
  );
  await store.change({
    patch: { locale: "fr-CA" },
    retireLegacyReaders: true,
    addWord: "Orvet",
  });
  assert.equal(store.load().settings.spelling, false);
  assert.deepEqual(store.load().settings.words, ["Orvet"]);
  const guard = legacyWritingSettingsSchema.parse(
    JSON.parse(f.values.get("grove.writing.settings.v1")!),
  );
  assert.equal(guard.enabled, false);
  assert.deepEqual(guard.words, ["Axolotl"]);
  assert.equal(f.open().load().settings.locale, "fr-CA");
  await store.change({ patch: { locale: "en-GB" } });
  assert.deepEqual(store.load().settings.words, ["Axolotl"]);
});

test("web changes serialize across tabs and patch authoritative words and controls", async () => {
  const f = fixture();
  const a = f.open(),
    b = f.open();
  await Promise.all([
    a.change({ addWord: "Axolotl" }),
    b.change({ addWord: "Orvet" }),
    a.change({ patch: { enabled: false } }),
  ]);
  assert.deepEqual(b.load().settings.words, ["Axolotl", "Orvet"]);
  assert.equal(b.load().settings.enabled, false);
});

test("failed web persistence keeps real tab-local choices and never claims a durable save", async () => {
  const f = fixture();
  const store = f.open();
  f.failNext();
  const result = await store.change({ patch: { enabled: false } });
  assert.equal(result.persisted, false);
  assert.equal(store.load().settings.enabled, false);
  await store.change({ addWord: "Axolotl" });
  assert.equal(store.load().settings.enabled, false);
  assert.deepEqual(store.load().settings.words, ["Axolotl"]);
});

test("interrupted web activation never enables non-US checks in an old reader", async () => {
  for (const boundary of [1, 2]) {
    const f = fixture();
    const store = f.open();
    f.failNext(boundary);
    const result = await store.change({
      patch: { locale: "de-CH" },
      retireLegacyReaders: true,
    });
    assert.equal(result.persisted, false);
    const raw = f.values.get("grove.writing.settings.v2");
    const guard = f.values.get("grove.writing.settings.v1");
    assert.ok(
      !raw ||
        legacyWritingSettingsSchema.parse(JSON.parse(guard!)).enabled === false,
    );
  }
});

test("a legacy writer cannot revive cleared words or resume a regional writer", async () => {
  const f = fixture();
  const store = f.open();
  await store.change({ addWord: "Axolotl" });
  await store.change({
    removeWord: "Axolotl",
    patch: { locale: "fr-CA" },
    retireLegacyReaders: true,
  });
  const guard = JSON.parse(f.values.get("grove.writing.settings.v1")!);
  f.values.set(
    "grove.writing.settings.v1",
    JSON.stringify({ ...guard, enabled: true, words: ["Staleword"] }),
  );
  assert.equal(store.load().settings.enabled, false);
  assert.equal(store.load().compatibilityPaused, true);
  await store.change({ patch: { locale: "en-US" } });
  assert.deepEqual(store.load().settings.words, []);
});

test("failed Web Lock acquisition retains honest tab-local opt-outs without unlocked writes", async () => {
  let writes = 0;
  const store = new storeModule.WebWritingPreferences(
    () => ({
      getItem: () => null,
      setItem: () => {
        writes++;
      },
    }),
    async () => {
      throw new Error("Synthetic lock failure");
    },
  );
  const result = await store.change({ patch: { enabled: false } });
  assert.equal(result.persisted, false);
  assert.equal(store.load().settings.enabled, false);
  assert.equal(writes, 0);
});

test("a failed save cannot adopt another tab's new record as its own baseline", async () => {
  for (const boundary of [2, 3]) {
    const f = fixture();
    await f.open().change({ addWord: "Axolotl" });
    const original = f.values.get(storeModule.webWritingKeys.current)!;
    const remote = JSON.parse(original);
    remote.model.version++;
    remote.model.controls.enabled = false;
    remote.guard.enabled = false;
    let reads = 0;
    const store = new storeModule.WebWritingPreferences(() => ({
      getItem(key) {
        if (
          key === storeModule.webWritingKeys.current &&
          ++reads === boundary
        ) {
          // A different tab commits between the last pre-save read and recovery.
          f.values.set(
            storeModule.webWritingKeys.current,
            JSON.stringify(remote),
          );
          f.values.set(
            storeModule.webWritingKeys.legacy,
            JSON.stringify(remote.guard),
          );
        }
        return f.values.get(key) ?? null;
      },
      setItem() {
        throw new Error("Must not write without a lock");
      },
    }));
    const result = await store.change({ patch: { automatic: false } });
    assert.equal(result.persisted, false);
    assert.equal(result.compatibilityPaused, true);
    assert.equal(result.settings.enabled, false);
    await assert.rejects(
      store.change({ addWord: "Orvet" }),
      /another tab|reload/i,
    );
  }
});

test("a failed migration marker preserves the tab's own committed record", async () => {
  const f = fixture();
  const store = f.open();
  f.failNext(3);
  const result = await store.change({ addWord: "Axolotl" });
  assert.equal(result.persisted, false);
  assert.equal(result.compatibilityPaused, false);
  assert.deepEqual(result.settings.words, ["Axolotl"]);
  const saved = await store.change({ patch: { automatic: false } });
  assert.equal(saved.persisted, true);
  assert.deepEqual(f.open().load().settings.words, ["Axolotl"]);
});

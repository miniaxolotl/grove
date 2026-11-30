import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import {
  writingSettingsSchema,
  applyWritingEdit,
} from "../../lib/shared/src/writing-settings.ts";

const dataRoot = new URL("../../lib/shared/data/writing/", import.meta.url);

test("regional dictionary sources are bundled with bounded, verifiable UTF-8 data and licenses", async () => {
  const manifest = await readFile(new URL("manifest.json", dataRoot), "utf8")
    .then(JSON.parse)
    .catch(() => null);
  assert.ok(manifest, "pinned local dictionary manifest is required");
  assert.deepEqual(Object.keys(manifest.dictionaries).sort(), [
    "de-AT",
    "de-CH",
    "de-DE",
    "en-NZ",
    "en-ZA",
    "fr",
  ]);
  for (const dictionary of Object.values(manifest.dictionaries) as {
    aff: { file: string; sha256: string; bytes: number };
    dic: { file: string; sha256: string; bytes: number };
    license: string;
  }[]) {
    assert.ok(dictionary.license);
    for (const entry of [dictionary.aff, dictionary.dic]) {
      assert.match(entry.file, /^[\w.-]+\.gz$/);
      assert.ok(entry.bytes < 6 * 1024 * 1024);
      const bytes = gunzipSync(await readFile(new URL(entry.file, dataRoot)));
      assert.equal(bytes.length, entry.bytes);
      assert.equal(
        createHash("sha256").update(bytes).digest("hex"),
        entry.sha256,
      );
    }
    const aff = gunzipSync(
      await readFile(new URL(dictionary.aff.file, dataRoot)),
    ).toString();
    assert.match(aff, /^SET UTF-8\s*$/m);
  }
});

test("real local regional spelling respects French forms, German compounds and Swiss orthography", async () => {
  const module = await import("../../lib/shared/src/writing-spelling.ts").catch(
    () => ({}),
  );
  assert.ok(
    "createSpellingChecker" in module,
    "a real multilingual local spelling engine is required",
  );
  const manifest = JSON.parse(
    await readFile(new URL("manifest.json", dataRoot), "utf8"),
  );
  const checker = await module.createSpellingChecker(async (key: string) => {
    const dictionary = manifest.dictionaries[key];
    return {
      aff: gunzipSync(await readFile(new URL(dictionary.aff.file, dataRoot))),
      dic: gunzipSync(await readFile(new URL(dictionary.dic.file, dataRoot))),
    };
  });
  const defaults = writingSettingsSchema.parse({});
  try {
    for (const [locale, text] of [
      ["fr-FR", "Les enfants mangent des pommes."],
      ["fr-CA", "Le courriel est prêt. Québec est une ville."],
      ["fr-BE", "Septante et nonante sont des nombres."],
      ["fr-CH", "Huitante est un nombre."],
      ["de-DE", "Die Krankenversicherung übernimmt die Kosten."],
      ["de-AT", "Die Marille und die Erdäpfel sind frisch."],
      ["de-CH", "Die Strasse ist breit. Der Fussball ist rund."],
      [
        "en-NZ",
        "The colour of the centre is grey. Māori whānau live in Wellington.",
      ],
      ["en-ZA", "The team is travelling to the braai."],
    ] as const) {
      const result = await checker.check(text, defaults, locale);
      assert.deepEqual(result.issues, [], locale);
      assert.equal(result.language, locale.slice(0, 2));
    }
    for (const [locale, text, original, replacement] of [
      [
        "fr-CA",
        "📌 L’ordinnateur est prêt. `ordinnateur`",
        "ordinnateur",
        "ordinateur",
      ],
      [
        "de-DE",
        "Die Krankenversicherunng hilft.",
        "Krankenversicherunng",
        "Krankenversicherung",
      ],
      ["de-CH", "Die Straße ist breit.", "Straße", "Strasse"],
      ["en-NZ", "The coluor is wrong.", "coluor", "colour"],
    ] as const) {
      const result = await checker.check(text, defaults, locale);
      const issue = result.issues.find((item) => item.original === original);
      assert.ok(issue, `${locale}: known spelling correction required`);
      assert.ok(issue.replacements.includes(replacement));
      assert.equal(text.slice(issue.from, issue.to), original);
      assert.equal(
        applyWritingEdit(text, issue, replacement),
        text.replace(original, replacement),
      );
      assert.ok(result.issues.every((item) => item.rule === "spelling"));
    }
    const personal = "Quuxnotebrand";
    assert.deepEqual(
      (
        await checker.check(
          personal,
          { ...defaults, words: [personal] },
          "fr-CA",
        )
      ).issues,
      [],
    );
    assert.ok(
      (await checker.check(personal, defaults, "fr-CA")).issues.length > 0,
    );
    assert.deepEqual(
      (await checker.check("Excalidraw et Canva.", defaults, "fr-CA")).issues,
      [],
    );
    const protectedText =
      "`ordinnateur` [ordinateur](https://example.test/ordinnateur)";
    assert.deepEqual(
      (await checker.check(protectedText, defaults, "fr-FR")).issues,
      [],
    );
    assert.deepEqual(
      (await checker.check("L’Excalidraw et l’ordinateur.", defaults, "fr-FR"))
        .issues,
      [],
    );
    const decomposed = "📌 L’e\u0301le\u0301phannt est ici.";
    const accented = await checker.check(decomposed, defaults, "fr-FR");
    const typo = accented.issues.find(
      (issue) => issue.original === "e\u0301le\u0301phannt",
    );
    assert.ok(typo);
    assert.ok(typo.replacements.includes("éléphant"));
    const bounded = await checker.check(
      " ".repeat(5996) + "ordinnateur",
      defaults,
      "fr-FR",
    );
    assert.equal(bounded.complete, false);
    assert.deepEqual(bounded.issues, []);
    const manyTypos = await checker.check(
      "quuxnotebrand ".repeat(80),
      defaults,
      "fr-FR",
    );
    assert.equal(manyTypos.issues.length, 50);
    assert.equal(manyTypos.complete, false);
    assert.equal(manyTypos.checkedTo, manyTypos.issues.at(-1)!.to);
    const exactlyFifty = await checker.check(
      Array(50).fill("quuxnotebrand").join(" "),
      defaults,
      "fr-FR",
    );
    assert.equal(exactlyFifty.issues.length, 50);
    assert.equal(exactlyFifty.complete, true);
  } finally {
    checker.dispose();
  }
});

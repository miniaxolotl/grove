import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { noteExportFilename } from "../../packages/website/src/lib/note-export.ts";

test("export names preserve existing authored-title and portable filename contracts", () => {
  for (const [content, name] of [
    ["", "untitled-note"],
    ["   \n", "untitled-note"],
    ["Untitled note", "untitled-note"],
    ["# Untitled note.md", "untitled-note"],
    ["## Field notes ##\nBody", "Field notes"],
    ["NUL", "note-NUL"],
    ["<:>", "untitled-note"],
    ["A/B", "A-B"],
  ]) {
    for (const extension of ["md", "pdf"] as const)
      assert.equal(
        noteExportFilename(content, extension),
        `${name}.${extension}`,
      );
  }
  const long = noteExportFilename("🌱".repeat(100), "md").slice(0, -3);
  assert.ok(new TextEncoder().encode(long).length <= 180);
  assert.ok(Array.from(long).length <= 80);
});

test("changing the displayed empty title cannot change an export filename", async () => {
  const source = readFileSync(
    new URL("../../packages/website/src/lib/note-export.ts", import.meta.url),
    "utf8",
  );
  for (const label of ["New note", "Sans titre", "A different default"]) {
    // Mutate only the presentation fallback, not the frozen compatibility alias.
    const changed = source.replace(
      '|| "Untitled note"',
      `|| ${JSON.stringify(label)}`,
    );
    assert.notEqual(changed, source);
    const variant = await import(
      `data:text/javascript;base64,${Buffer.from(transformSync(changed, { loader: "ts", format: "esm" }).code).toString("base64")}`
    );
    assert.equal(variant.noteExportTitle(""), label);
    for (const content of ["", "Untitled note", "# Field notes", "---"])
      assert.equal(
        variant.noteExportFilename(content, "md"),
        noteExportFilename(content, "md"),
      );
  }
});

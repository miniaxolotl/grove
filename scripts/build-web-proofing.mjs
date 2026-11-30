import { build } from "esbuild";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { writingDataAssets } from "./writing-data-assets.mjs";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "packages/website/public/proofing");
const harper = join(root, "lib/shared/node_modules/harper.js");
await mkdir(output, { recursive: true });
const dictionaries = await writingDataAssets(root);
for (const [file, bytes] of Object.entries(dictionaries.files)) {
  await mkdir(dirname(join(output, file)), { recursive: true });
  await writeFile(join(output, file), bytes);
}
await Promise.all([
  build({
    entryPoints: [join(root, "lib/shared/src/writing-harper-worker.ts")],
    bundle: true,
    platform: "browser",
    format: "esm",
    minify: true,
    define: { process: "undefined" },
    // Use the Markdown entity decoder for workers (the browser decoder needs document).
    conditions: ["worker"],
    inject: [join(root, "lib/shared/src/writing-web-asset.ts")],
    outfile: join(output, "worker.js"),
  }),
  copyFile(
    join(harper, "dist/harper_wasm_slim_bg.wasm"),
    join(output, "harper.wasm"),
  ),
  copyFile(join(harper, "LICENSE"), join(output, "LICENSE.txt")),
]);

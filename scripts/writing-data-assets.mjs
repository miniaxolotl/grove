import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

/** Both distributions carry identical source/data/notice bytes. No network I/O. */
export async function writingDataAssets(root) {
  const inputRoot = "lib/shared/data/writing";
  const manifestBytes = await readFile(join(root, inputRoot, "manifest.json"));
  const manifest = JSON.parse(manifestBytes);
  const prefix = `dictionaries/${manifest.revision}`;
  const files = { [`${prefix}/manifest.json`]: manifestBytes };
  const inputs = [`${inputRoot}/manifest.json`];
  for (const binary of manifest.binaries) {
    if (
      !/^lib\/shared\/node_modules\/(?:harper\.js|hunspell-asm)\/[\w./-]+$/.test(
        binary.file,
      ) ||
      binary.file.split("/").includes("..")
    )
      throw new Error("Invalid writing binary path");
    const bytes = await readFile(join(root, binary.file));
    if (
      bytes.byteLength !== binary.bytes ||
      createHash("sha256").update(bytes).digest("hex") !== binary.sha256
    )
      throw new Error(`Writing binary integrity mismatch: ${binary.file}`);
    inputs.push(binary.file);
  }
  for (const entry of manifest.files) {
    if (
      !/^(?:[\w.-]+\/)*[\w.-]+$/.test(entry.file) ||
      entry.file.split("/").includes("..")
    )
      throw new Error("Invalid writing asset path");
    const path = `${inputRoot}/${entry.file}`;
    const bytes = await readFile(join(root, path));
    if (
      bytes.byteLength !== entry.bytes ||
      createHash("sha256").update(bytes).digest("hex") !== entry.sha256
    )
      throw new Error(`Writing asset integrity mismatch: ${entry.file}`);
    files[`${prefix}/${entry.file}`] = bytes;
    inputs.push(path);
  }
  for (const name of ["README.md", "NOTICES.txt"]) {
    files[`${prefix}/${name}`] = await readFile(join(root, inputRoot, name));
    inputs.push(`${inputRoot}/${name}`);
  }
  return { files, inputs, notices: files[`${prefix}/NOTICES.txt`].toString() };
}

import manifest from "../data/writing/manifest.json" with { type: "json" };
import type { SpellingDictionaryKey } from "./writing-spelling.ts";

export const writingAssetRevision = manifest.revision;
export const writingDictionaryAssets = Object.values(
  manifest.dictionaries,
).flatMap((dictionary) => [dictionary.aff.file, dictionary.dic.file]);
export const writingHarperBytes = manifest.binaries[0].bytes;
const unavailable = () => new Error("Local writing checks are unavailable.");

async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number) {
  // This helper owns the stream and always consumes or cancels it. Releasing a
  // closed decompression reader can synchronously hang WebKit workers; no later
  // consumer needs its lock, so let the terminal stream/reader be collected.
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw unavailable();
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function verify(
  bytes: Uint8Array<ArrayBuffer>,
  expected: { bytes: number; sha256: string },
) {
  if (bytes.byteLength !== expected.bytes) throw unavailable();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (
    [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("") !==
    expected.sha256
  )
    throw unavailable();
}

/** Validate the exact bytes that the WASM glue will instantiate, not a second
 * request or a URL's name. A cached older binary must fail closed. */
export async function verifyHarperResponse(response: Response) {
  if (!response.ok || !response.body) throw unavailable();
  const expected = manifest.binaries[0];
  const bytes = await boundedBytes(response.body, expected.bytes);
  await verify(bytes, expected);
  return new Response(bytes, {
    headers: { "Content-Type": "application/wasm" },
  });
}

/** No caller-supplied asset paths. Only versioned first-party bundled files. */
export async function loadSpellingDictionary(
  key: SpellingDictionaryKey,
  workerURL: URL,
  fetcher: typeof fetch = fetch,
) {
  try {
    const dictionary = manifest.dictionaries[key];
    if (
      !dictionary ||
      !["https:", "http:", "chrome-extension:", "moz-extension:"].includes(
        workerURL.protocol,
      )
    )
      throw unavailable();
    const read = async (entry: typeof dictionary.aff) => {
      const pinned = manifest.files.find((file) => file.file === entry.file);
      if (
        !pinned ||
        pinned.bytes > 6 * 1024 * 1024 ||
        entry.bytes > 6 * 1024 * 1024
      )
        throw unavailable();
      const url = new URL(
        `dictionaries/${writingAssetRevision}/${entry.file}`,
        workerURL,
      );
      const response = await fetcher(url.href, {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
        signal: AbortSignal.timeout(10000),
      });
      if (
        !response.ok ||
        !response.body ||
        (response.url && response.url !== url.href)
      )
        throw unavailable();
      const compressed = await boundedBytes(response.body, pinned.bytes);
      await verify(compressed, pinned);
      const decompressed = new Blob([compressed])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      const bytes = await boundedBytes(decompressed, entry.bytes);
      await verify(bytes, entry);
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return bytes;
    };
    const aff = await read(dictionary.aff);
    const dic = await read(dictionary.dic);
    return { aff, dic };
  } catch {
    throw unavailable();
  }
}

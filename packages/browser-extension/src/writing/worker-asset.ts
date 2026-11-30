import {
  writingAssetRevision,
  writingDictionaryAssets,
  writingHarperBytes,
  verifyHarperResponse,
} from "@lib/shared/writing-assets";

// esbuild binds worker-local fetch to this loader. In Firefox's
// offline mode worker fetch rejects moz-extension: resources, even though
// their bytes are in the installed ZIP. XHR reads them without a network.
export function fetch(
  input: RequestInfo | URL,
  options?: RequestInit,
): Promise<Response> {
  const asset = String(input);
  const allowed = [
    "harper.wasm",
    ...writingDictionaryAssets.map(
      (file) => `dictionaries/${writingAssetRevision}/${file}`,
    ),
  ].map((path) => new URL(path, globalThis.location.href).href);
  if (!allowed.includes(asset))
    return Promise.reject(new Error("Expected a packaged writing asset."));
  return new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest();
    if (options?.signal?.aborted) {
      reject(new Error("Local asset loading stopped."));
      return;
    }
    const abort = () => {
      request.abort();
      reject(new Error("Local asset loading stopped."));
    };
    options?.signal?.addEventListener("abort", abort, { once: true });
    const cleanup = () => options?.signal?.removeEventListener("abort", abort);
    request.open("GET", asset);
    request.timeout = 10000;
    request.responseType = "arraybuffer";
    request.onload = () => {
      cleanup();
      if (
        !(request.response instanceof ArrayBuffer) ||
        !request.response.byteLength ||
        request.response.byteLength >
          (asset.endsWith("/harper.wasm")
            ? writingHarperBytes
            : 6 * 1024 * 1024)
      ) {
        reject(new Error("Missing packaged writing asset."));
        return;
      }
      resolve(
        new Response(request.response, {
          headers: { "Content-Type": "application/wasm" },
        }),
      );
    };
    request.onerror = request.ontimeout = () => {
      cleanup();
      reject(new Error("Cannot read the packaged writing asset."));
    };
    request.send();
  }).then((response) =>
    asset.endsWith("/harper.wasm") ? verifyHarperResponse(response) : response,
  );
}

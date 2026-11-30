import { verifyHarperResponse } from "./writing-assets.ts";

/** Bound to the built web worker only; never touches a page's fetch function. */
export async function fetch(input: RequestInfo | URL, options?: RequestInit) {
  const url = new URL(String(input), globalThis.location.href);
  if (url.origin !== globalThis.location.origin)
    throw new Error("Expected a local writing asset.");
  const response = await globalThis.fetch(url.href, {
    ...options,
    credentials: "omit",
    redirect: "error",
    signal: options?.signal ?? AbortSignal.timeout(10000),
  });
  return url.pathname.endsWith("/harper.wasm")
    ? verifyHarperResponse(response)
    : response;
}

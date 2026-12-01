/// <reference lib="webworker" />
import { createBinaryModuleFromUrl } from "harper.js";
import { createHarperChecker } from "./writing-harper.ts";
import type { HarperRequest, HarperReply } from "./writing-client.ts";
import {
  defaultWritingLocale,
  resolveWritingLocale,
} from "./writing-locales.ts";
import {
  loadSpellingDictionary,
  writingAssetRevision,
} from "./writing-assets.ts";
import { createSpellingChecker } from "./writing-spelling.ts";

export function runHarperWorker(scope: DedicatedWorkerGlobalScope) {
  const location = new URL(scope.location.href);
  let asset = location.searchParams.get("wasm");
  let checker: ReturnType<typeof createHarperChecker> | undefined;
  let spelling: ReturnType<typeof createSpellingChecker> | undefined;
  let queued: Extract<HarperRequest, { type: "check" }> | undefined;
  let running = false;
  const drain = async () => {
    running = true;
    while (queued) {
      const data = queued;
      queued = undefined;
      try {
        const locale =
          data.locale !== undefined
            ? data.locale
            : data.settings.locale !== undefined
              ? data.settings.locale
              : defaultWritingLocale;
        const profile = resolveWritingLocale(locale);
        if (
          !profile ||
          (data.assets !== writingAssetRevision &&
            (data.assets || locale !== defaultWritingLocale))
        )
          throw new Error("Incompatible local assets");
        let result;
        if (profile.dictionary) {
          if (checker) {
            await (await checker).dispose();
            checker = undefined;
          }
          spelling ??= createSpellingChecker((key) =>
            loadSpellingDictionary(key, location),
          );
          result = await spelling.check(
            data.text,
            data.settings,
            profile.locale,
          );
        } else {
          spelling?.dispose();
          spelling = undefined;
          if (!asset) throw new Error("Missing local asset");
          const url = new URL(asset, location);
          if (url.protocol !== location.protocol || url.host !== location.host)
            throw new Error("Expected bundled asset");
          checker ??= createHarperChecker(
            createBinaryModuleFromUrl(url.href, "slim"),
          );
          result = await (
            await checker
          ).check(data.text, data.settings, locale);
        }
        scope.postMessage({
          id: data.id,
          result,
          assets: writingAssetRevision,
        } satisfies HarperReply);
      } catch {
        scope.postMessage({
          id: data.id,
          assets: writingAssetRevision,
        } satisfies HarperReply);
      }
    }
    running = false;
  };
  scope.addEventListener("message", ({ data }: MessageEvent<HarperRequest>) => {
    if (data.type === "boot") {
      if (!checker) asset = data.wasm;
      return;
    }
    if (data.type !== "check") return;
    if (queued)
      scope.postMessage({
        id: queued.id,
        superseded: true,
        assets: writingAssetRevision,
      } satisfies HarperReply);
    queued = data;
    if (!running) void drain();
  });
}
runHarperWorker(self as DedicatedWorkerGlobalScope);

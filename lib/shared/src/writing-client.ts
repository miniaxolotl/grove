import type { WritingResult, WritingSettings } from "./writing-settings.ts";
import {
  defaultWritingLocale,
  resolveWritingLocale,
  type WritingLocale,
} from "./writing-locales.ts";
import { writingAssetRevision } from "./writing-assets.ts";

export class WritingCheckSuperseded extends Error {
  constructor() {
    super("Writing changed. Check it again.");
  }
}

export type HarperRequest =
  | { type: "boot"; wasm: string }
  | {
      type: "check";
      id: number;
      text: string;
      settings: WritingSettings;
      locale?: WritingLocale;
      assets?: string;
    };
export type HarperReply = {
  id: number;
  result?: WritingResult;
  assets?: string;
  superseded?: boolean;
};
type WorkerPort = Pick<
  Worker,
  "postMessage" | "terminate" | "addEventListener" | "removeEventListener"
>;
const unavailable = () => new Error("Local writing checks are unavailable.");

export function createHarperClient(worker: WorkerPort) {
  const pending = new Map<
    number,
    {
      resolve: (result: WritingResult) => void;
      reject: (err: Error) => void;
      locale: WritingLocale;
    }
  >();
  let sequence = 0,
    closed = false;
  let active: number | undefined;
  let queued: Extract<HarperRequest, { type: "check" }> | undefined;
  const post = (data: Extract<HarperRequest, { type: "check" }>) => {
    active = data.id;
    try {
      worker.postMessage(data);
    } catch {
      dispose();
    }
  };
  const reply = (event: MessageEvent<HarperReply>) => {
    const { id, result, assets, superseded } = event.data;
    if (id !== active) return;
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (superseded) request.reject(new WritingCheckSuperseded());
    else if (
      result &&
      assets === writingAssetRevision &&
      result.language === resolveWritingLocale(request.locale)?.language
    )
      request.resolve(result);
    else request.reject(unavailable());
    active = undefined;
    if (queued) {
      const next = queued;
      queued = undefined;
      post(next);
    }
  };
  const dispose = () => {
    if (closed) return;
    closed = true;
    worker.removeEventListener("message", reply);
    worker.removeEventListener("error", dispose);
    worker.removeEventListener("messageerror", dispose);
    worker.terminate();
    for (const request of pending.values()) request.reject(unavailable());
    pending.clear();
    queued = undefined;
    active = undefined;
  };
  worker.addEventListener("message", reply);
  worker.addEventListener("error", dispose);
  worker.addEventListener("messageerror", dispose);
  return {
    check(
      text: string,
      settings: WritingSettings,
      locale: WritingLocale | null = settings.locale === undefined
        ? defaultWritingLocale
        : settings.locale,
    ): Promise<WritingResult> {
      if (closed) return Promise.reject(unavailable());
      const profile = resolveWritingLocale(locale);
      if (!profile) return Promise.reject(unavailable());
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        if (queued) {
          pending.get(queued.id)?.reject(new WritingCheckSuperseded());
          pending.delete(queued.id);
        }
        pending.set(id, { resolve, reject, locale: profile.locale });
        const data = {
          type: "check",
          id,
          text: text.slice(0, 6001),
          settings: structuredClone(settings),
          locale: profile.locale,
          assets: writingAssetRevision,
        } satisfies HarperRequest;
        if (active !== undefined) queued = data;
        else post(data);
      });
    },
    dispose,
  };
}

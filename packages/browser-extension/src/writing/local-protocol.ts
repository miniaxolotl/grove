import { writingAssetRevision } from "@lib/shared/writing-assets";
import { resolveWritingLocale } from "@lib/shared/writing-core";
import type { WritingResult, WritingSettings } from "./core.ts";

export const writingHostIdentity = Object.freeze({
  kind: "grove-writing-host",
  protocol: 2,
  assets: writingAssetRevision,
});
const unavailable = () => new Error("Local writing checks are unavailable.");

export function isCurrentWritingHost(
  value: unknown,
): value is typeof writingHostIdentity & Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return (
    fields.kind === writingHostIdentity.kind &&
    fields.protocol === writingHostIdentity.protocol &&
    fields.assets === writingHostIdentity.assets
  );
}

export function acceptLocalWritingReply(
  value: unknown,
  settings: WritingSettings,
): WritingResult {
  if (!isCurrentWritingHost(value)) throw unavailable();
  const reply = value as typeof writingHostIdentity & {
    locale?: unknown;
    result?: WritingResult;
  };
  const profile = resolveWritingLocale(settings.locale);
  const result = reply.result;
  if (
    !profile ||
    reply.locale !== profile.locale ||
    !result ||
    result.language !== profile.language ||
    !Array.isArray(result.issues) ||
    result.issues.length > 50 ||
    typeof result.complete !== "boolean" ||
    !Number.isInteger(result.checkedTo) ||
    result.checkedTo < 0 ||
    result.checkedTo > 6000
  )
    throw unavailable();
  return result;
}

/** Probe with no draft first; replace only this extension's exact private host. */
export async function compatibleWritingHost<T>(options: {
  find(): Promise<T | undefined>;
  probe(host: T): Promise<boolean>;
  create(): Promise<void>;
  close?: () => Promise<void>;
}): Promise<T> {
  const existing = await options.find();
  if (existing) {
    if (await options.probe(existing)) return existing;
    if (!options.close) throw unavailable();
    await options.close();
  }
  await options.create();
  const created = await options.find();
  if (!created || !(await options.probe(created))) throw unavailable();
  return created;
}

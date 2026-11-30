import {
  writingSettingsSchema,
  type WritingPatch,
  type WritingSettings,
} from "@lib/shared/writing-settings";
import { WebWritingPreferences, webWritingKeys } from "./preference-store";
export type { WritingPatch, WritingSettings };
export const NATIVE_WRITING_ATTRIBUTE = "data-grove-native-writing";
export const WRITING_SETTINGS_EVENT = "grove:writing-settings";
const stores = new WeakMap<Window, WebWritingPreferences>();
function store() {
  let current = stores.get(window);
  if (!current) {
    const locks =
      typeof navigator !== "undefined" ? navigator.locks : undefined;
    current = new WebWritingPreferences(
      () => localStorage,
      locks
        ? (run) => locks.request("grove:writing-preferences:v2", run)
        : undefined,
    );
    stores.set(window, current);
  }
  return current;
}
export function defaultWritingSettings(): WritingSettings {
  return writingSettingsSchema.parse({});
}
export function loadWritingPreferences() {
  return typeof window === "undefined"
    ? new WebWritingPreferences(() => ({
        getItem: () => null,
        setItem() {},
      })).load()
    : store().load();
}
export function loadWritingSettings(): WritingSettings {
  return loadWritingPreferences().settings;
}
export async function changeWritingSettings(
  change: unknown,
): Promise<WritingSettings> {
  const result = await store().change(change);
  window.dispatchEvent(new CustomEvent(WRITING_SETTINGS_EVENT));
  return result.settings;
}
export function saveWritingSettings(patch: WritingPatch) {
  return changeWritingSettings({ patch });
}
export function confirmWritingRegion(locale: string) {
  if (locale === "en-US" || loadWritingPreferences().legacyRetired) return true;
  return window.confirm(
    "Close or reload other Grove tabs before changing writing language or region. Have you done that?",
  );
}
export function subscribeWritingSettings(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      Object.values(webWritingKeys).some((key) => key === event.key)
    )
      listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(WRITING_SETTINGS_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(WRITING_SETTINGS_EVENT, listener);
  };
}

import { z } from "zod";
import {
  proofingCheckSchema,
  proofingConsentSchema,
  proofingConsentStatusSchema,
} from "@lib/shared/proofing-contract";
import { checkLocally } from "./writing/local-check.ts";
import { reviewActionSchema } from "./writing/review.ts";
import {
  writingRequestSchema,
  unavailableWriting,
  type WritingAvailability,
} from "@lib/shared/writing-assistance";
import { GroveError } from "@lib/shared/contracts";
import { webCaptureSchema } from "@lib/shared/web-capture";
import { NOTE_CONTENT_MAX, PROOFING_CONTENT_MAX } from "@lib/shared/limits";
import { BrowserOAuth } from "./oauth.ts";
import { ExtensionClient } from "./client.ts";
import {
  nativeBrowser as host,
  extensionConfig as config,
  storageAdapter,
  trustedPanel,
  writingSenderOrigin,
  writingSitePattern,
  type MessageSender,
} from "./webextension.ts";
import { contextMenuCapture, openNativePanel, tabSource } from "./platform.ts";
import { ensureGrace, readGrace } from "./grace.ts";
import {
  WritingPreferencesStore,
  writingSettingsFor,
  writingBrowserKey,
  legacyWritingBrowserKey,
  sameWritingPreferences,
} from "./writing/preferences.ts";
import {
  effectiveWritingSettings,
  writingSettingsSchema,
} from "./writing/core.ts";

const local = storageAdapter(host.storage.local),
  session = storageAdapter(host.storage.session);
const oauth = new BrowserOAuth(config, local, session, host.identity);
const client = new ExtensionClient(config, local, session, oauth);
const proofingPending = new Map<
  string,
  { id: string; abort: AbortController }
>();
const proofingSettingsPending = new Map<
  string,
  { writing: boolean; abort: AbortController }
>();
function abortProofing() {
  for (const pending of proofingPending.values()) pending.abort.abort();
  proofingPending.clear();
}
const writing = new WritingPreferencesStore(local, config.apiOrigin, () =>
  host.storage.local.get(null),
);
const ready =
  host.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }) ??
  Promise.resolve();
const preferenceSchema = z
  .object({
    enabled: z.boolean().default(true),
    theme: z.enum(["system", "light", "dark"]).default("system"),
  })
  .strict();
// A native menu can wake the worker before its persisted settings are read.
let enabled: boolean | undefined;
async function preferences() {
  return preferenceSchema.parse((await local.get("preferences")) ?? {});
}
const request = z
  .object({
    kind: z.enum([
      "preferences",
      "configure",
      "state",
      "login",
      "logout",
      "edit",
      "save",
      "clear",
      "notebooks",
      "search",
      "read",
      "sharing",
      "publish",
      "unshare",
      "reconcile",
      "attach",
      "followSource",
      "inbox",
      "takeInbox",
      "writingState",
      "writingConfigure",
      "grace",
    ]),
    windowId: z.number().int().nonnegative(),
    accountId: z.uuid().optional(),
    connectionId: z.uuid().optional(),
    payload: z.unknown().optional(),
  })
  .strict();
const sourceInput = z.object({
  text: z.string().max(NOTE_CONTENT_MAX),
  source: webCaptureSchema,
});
const edit = z
  .object({
    text: z.string().max(NOTE_CONTENT_MAX).optional(),
    projectId: z.uuid().nullable().optional(),
    source: webCaptureSchema.nullable().optional(),
  })
  .strict();
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(run: () => Promise<T>): Promise<T> {
  const result = tail.then(() => ready).then(run);
  tail = result.catch(() => {});
  return result;
}
const inboxKey = (id: number) => `inbox:${id}`;
async function inbox(id: number) {
  const stored = await session.get(inboxKey(id));
  const schema = z.array(
    z.object({
      id: z.uuid(),
      text: z.string().max(NOTE_CONTENT_MAX),
      source: webCaptureSchema,
      createdAt: z.number(),
      accountId: z.uuid().nullable(),
    }),
  );
  const parsed = schema.safeParse(stored);
  const identity = (await session.get("identity")) as
    | { accountId: string }
    | undefined;
  const items = (parsed.success ? parsed.data : []).filter(
    (item) =>
      item.createdAt > Date.now() - 86400000 &&
      (!item.accountId || item.accountId === identity?.accountId),
  );
  if (items.length === 0) {
    if (stored !== undefined) await session.remove(inboxKey(id));
  } else if (JSON.stringify(stored) !== JSON.stringify(items))
    await session.set(inboxKey(id), items);
  return items;
}
async function dispatch(raw: unknown) {
  const message = request.parse(raw),
    id = message.windowId;
  if (message.kind === "preferences") return preferences();
  if (message.kind === "grace")
    return readGrace(host.storage.local, host.storage.sync);
  if (message.kind === "writingState" || message.kind === "writingConfigure") {
    const identity = (await session.get("identity")) as
      | { accountId: string; connectionId: string }
      | undefined;
    if (
      message.accountId &&
      (message.accountId !== identity?.accountId ||
        message.connectionId !== identity?.connectionId)
    )
      throw new Error("Account changed. Reopen Grove.");
    if (message.kind === "writingState")
      return writing.read(identity?.accountId);
    const result = await writing.configure(
      identity?.accountId,
      message.payload,
    );
    await refreshWritingTabs();
    await fenceWritingEffects(result);
    return result;
  }
  if (message.kind === "configure") {
    const changes = z
      .object({
        enabled: z.boolean().optional(),
        theme: z.enum(["system", "light", "dark"]).optional(),
      })
      .strict()
      .parse(message.payload);
    const next = preferenceSchema.parse({
      ...(await preferences()),
      ...changes,
    });
    await local.set("preferences", next);
    await menus();
    await refreshWritingTabs();
    if (!next.enabled) await fenceWritingEffects();
    return next;
  }
  if (
    !(await preferences()).enabled &&
    !["logout", "writingState", "writingConfigure"].includes(message.kind)
  )
    throw new Error("Grove is turned off. Turn it on to continue.");
  if (!["state", "login", "inbox"].includes(message.kind)) {
    const current = (await session.get("identity")) as
      | { accountId: string; connectionId: string }
      | undefined;
    if (
      !current ||
      current.accountId !== message.accountId ||
      current.connectionId !== message.connectionId
    )
      throw new Error("Account changed. Reopen Grove before continuing.");
  }
  switch (message.kind) {
    case "state":
      return client.state(id);
    case "login":
      return client.login(id);
    case "logout": {
      let cancellationUncertain = false;
      try {
        await fenceWritingEffects();
      } catch {
        cancellationUncertain = true;
      }
      await client.logout();
      await host.storage.session.clear();
      if (cancellationUncertain)
        throw new Error(
          "Signed out locally. Server cancellation could not be confirmed; pending AI requests expire after 15 minutes and cannot restore this signed-out session.",
        );
      return true;
    }
    case "edit":
      return client.edit(id, edit.parse(message.payload));
    case "save":
      return client.save(id, z.uuid().optional().parse(message.payload));
    case "clear":
      return client.clear(id);
    case "notebooks":
      return client.notebooks(
        z.string().max(2048).optional().parse(message.payload),
      );
    case "search":
      return client.search(
        z
          .object({
            query: z.string().max(1000),
            cursor: z.string().max(2048).optional(),
          })
          .strict()
          .parse(message.payload),
      );
    case "read":
      return client.read(z.uuid().parse(message.payload));
    case "sharing":
      return client.sharing(z.uuid().parse(message.payload));
    case "publish": {
      const input = z
        .object({
          id: z.uuid(),
          expectedVersion: z.number().int().min(0),
          expectedTargetVersion: z.number().int().positive(),
          duration: z.enum(["1h", "4h", "1d", "1w", "2w", "1mo"]).nullable(),
        })
        .strict()
        .parse(message.payload);
      const { id: noteId, ...settings } = input;
      return client.publish(noteId, { ...settings, includeDescendants: false });
    }
    case "unshare": {
      const input = z
        .object({
          id: z.uuid(),
          shareId: z.uuid(),
          expectedVersion: z.number().int().positive(),
        })
        .strict()
        .parse(message.payload);
      return client.unshare(input.id, input.shareId, input.expectedVersion);
    }
    case "reconcile":
      return client.reconcile(id, z.uuid().parse(message.payload));
    case "followSource": {
      const [tab] = await host.tabs.query({ active: true, windowId: id });
      return client.followSource(id, tabSource(tab, Date.now()));
    }
    case "attach": {
      const [tab] = await host.tabs.query({ active: true, windowId: id });
      const source = tabSource(tab, Date.now());
      if (!source)
        throw new Error(
          "Page access is unavailable. Use Grove from this page's context menu, or enter a source URL manually.",
        );
      return source;
    }
    case "inbox":
      return inbox(id);
    case "takeInbox": {
      const items = await inbox(id),
        key = z.uuid().parse(message.payload),
        item = items.find((item) => item.id === key);
      if (!item) throw new Error("Capture expired or changed account.");
      await client.clear(id);
      const draft = await client.edit(id, {
        ...sourceInput.parse(item),
        textOrigin: "quoted",
      });
      await session.set(
        inboxKey(id),
        items.filter((item) => item.id !== key),
      );
      return draft;
    }
  }
}
async function localWriting(raw: unknown) {
  await ready;
  const message = z
    .object({
      kind: z.literal("writingCheck"),
      windowId: z.number().int().nonnegative(),
      accountId: z.uuid(),
      connectionId: z.uuid(),
      payload: z
        .object({
          text: z.string().max(PROOFING_CONTENT_MAX),
        })
        .strict(),
    })
    .strict()
    .parse(raw);
  const identity = (await session.get("identity")) as
    | { accountId: string; connectionId: string }
    | undefined;
  if (
    !identity ||
    identity.accountId !== message.accountId ||
    identity.connectionId !== message.connectionId ||
    !(await preferences()).enabled
  )
    throw new Error("Writing checks are paused or the account changed.");
  const before = await writing.read(identity.accountId);
  if (!before.settings.enabled) throw new Error("Writing assistance is off.");
  const result = await checkLocally(
    message.payload.text,
    effectiveWritingSettings(before.settings),
  );
  const after = await writing.read(identity.accountId);
  const current = (await session.get("identity")) as typeof identity;
  if (
    !sameWritingPreferences(after, before) ||
    !(await preferences()).enabled ||
    current?.accountId !== identity.accountId ||
    current?.connectionId !== identity.connectionId
  )
    throw new Error("Writing settings changed. Check again.");
  return result;
}
async function websiteWriting(raw: unknown, sender: MessageSender) {
  const origin = writingSenderOrigin(sender, host.runtime.id);
  if (
    !origin ||
    !host.permissions ||
    !(await host.permissions.contains({
      origins: [writingSitePattern(origin, config.target)],
    }))
  )
    throw new Error("Website access is unavailable.");
  const message = z
    .object({
      kind: z.enum([
        "writingSiteState",
        "writingSiteCheck",
        "writingSiteAddWord",
      ]),
      payload: z
        .object({
          text: z.string().max(NOTE_CONTENT_MAX).optional(),
          word: z.string().max(80).optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .parse(raw);
  const current = (await session.get("identity")) as
    | { accountId: string; connectionId: string }
    | undefined;
  const enabled = (await preferences()).enabled;
  if (!enabled) {
    if (message.kind === "writingSiteState")
      return { settings: writingSettingsSchema.parse({ enabled: false }) };
    throw new Error("Writing assistance is paused.");
  }
  const before = await writing.read(current?.accountId);
  const settings = writingSettingsFor(before, origin, enabled);
  if (message.kind === "writingSiteState") {
    const identity = (await session.get("identity")) as {
      writingTools?: WritingAvailability;
    };
    let binding: string | null = null;
    if (
      current &&
      settings.enabled &&
      settings.aiRewrites &&
      sender.documentId
    ) {
      binding = crypto.randomUUID();
      await session.set(`writingBinding:${binding}`, {
        accountId: current.accountId,
        connectionId: current.connectionId,
        origin,
        tabId: sender.tab!.id,
        documentId: sender.documentId,
        ids: [],
        createdAt: Date.now(),
      });
    }
    return {
      binding,
      tools: identity?.writingTools ?? unavailableWriting,
      settings: settings.enabled
        ? settings
        : writingSettingsSchema.parse({ enabled: false }),
    };
  }
  if (!settings.enabled)
    throw new Error("Writing assistance is off for this site.");
  if (message.kind === "writingSiteAddWord") {
    if (!settings.spelling) throw new Error("Spelling is off for this site.");
    return serial(async () => {
      if (
        ((await session.get("identity")) as typeof current)?.accountId !==
          current?.accountId ||
        !(await preferences()).enabled
      )
        throw new Error("Account changed.");
      if (
        !writingSettingsFor(
          await writing.read(current?.accountId),
          origin,
          (await preferences()).enabled,
        ).spelling
      )
        throw new Error("Spelling is off for this domain.");
      await writing.configure(current?.accountId, {
        addWord: message.payload?.word,
      });
      await refreshWritingTabs();
      return true;
    });
  }
  const result = await checkLocally(message.payload?.text ?? "", settings);
  const after = await writing.read(current?.accountId),
    identity = (await session.get("identity")) as typeof current;
  if (
    !sameWritingPreferences(before, after) ||
    identity?.accountId !== current?.accountId ||
    identity?.connectionId !== current?.connectionId ||
    !(await preferences()).enabled ||
    !(await host.permissions.contains({
      origins: [writingSitePattern(origin, config.target)],
    }))
  )
    throw new Error("Writing settings changed. Check again.");
  return result;
}
type WritingBinding = {
  accountId: string;
  connectionId: string;
  origin?: string;
  tabId?: number;
  documentId?: string;
  ids: string[];
  active?: string[];
  createdAt: number;
};
async function fenceWritingEffects(
  state?: Awaited<ReturnType<typeof writing.read>>,
  removedPermissions = false,
) {
  abortProofing();
  const identity = (await session.get("identity")) as
    | { accountId: string; connectionId: string }
    | undefined;
  if (!identity) return;
  const entries = Object.entries(await host.storage.session.get(null)).filter(
    ([key]) =>
      key.startsWith("writingBinding:") || key.startsWith("writingPanel:"),
  );
  for (const [key, raw] of entries) {
    const binding = raw as WritingBinding;
    if (
      binding.accountId !== identity.accountId ||
      binding.connectionId !== identity.connectionId ||
      !binding.active?.length
    )
      continue;
    if (removedPermissions) {
      if (
        !binding.origin ||
        (await host.permissions?.contains({
          origins: [writingSitePattern(binding.origin, config.target)],
        }))
      )
        continue;
    } else if (
      state &&
      (binding.origin
        ? writingSettingsFor(state, binding.origin)
        : state.settings
      ).enabled &&
      (binding.origin
        ? writingSettingsFor(state, binding.origin)
        : state.settings
      ).aiRewrites
    )
      continue;
    for (const id of binding.active) {
      try {
        await client.cancelWriting(id);
      } catch {
        throw new Error(
          "AI tools are paused here, but server cancellation could not be confirmed. Pending requests expire after 15 minutes; reopen Grove to reconcile them.",
        );
      }
    }
    binding.active = [];
    await session.set(key, binding);
  }
}
async function enhancedWriting(
  raw: unknown,
  sender: MessageSender,
  panel: boolean,
) {
  await ready;
  const message = z
    .strictObject({
      kind: z.enum([
        "writingEnhancedState",
        "writingEnhancedConsent",
        "writingEnhancedCheck",
        "writingEnhancedEligible",
        "writingEnhancedCancel",
      ]),
      windowId: z.int().nonnegative().optional(),
      accountId: z.uuid().optional(),
      connectionId: z.uuid().optional(),
      payload: z.strictObject({
        target: z.enum(["editor", "site"]).optional(),
        expectedSite: z.string().max(300).optional(),
        id: z.uuid().optional(),
        consent: proofingConsentSchema.optional(),
        input: proofingCheckSchema.optional(),
        mode: z.enum(["manual", "automatic"]).optional(),
      }),
    })
    .parse(raw);
  if (
    !panel &&
    ["writingEnhancedState", "writingEnhancedConsent"].includes(message.kind)
  )
    throw new Error("Open Grove settings to change enhanced checks.");
  const owner = panel
    ? `panel:${message.windowId}`
    : `site:${sender.tab?.id}:${sender.documentId ?? sender.url}`;
  const previous = proofingPending.get(owner);
  if (message.kind === "writingEnhancedCancel") {
    if (previous && previous.id === message.payload.id) {
      previous.abort.abort();
      proofingPending.delete(owner);
    }
    return true;
  }
  const pending = {
    id: message.payload.id ?? "",
    abort: new AbortController(),
  };
  let settingsKey: string | undefined;
  let settingsOperation:
    | { writing: boolean; abort: AbortController }
    | undefined;
  if (message.kind === "writingEnhancedCheck") {
    previous?.abort.abort();
    if (!previous && proofingPending.size >= 8)
      throw new Error("Please wait for the current check.");
    proofingPending.set(owner, pending);
  }
  try {
    const identity = (await session.get("identity")) as
      | { accountId: string; connectionId: string }
      | undefined;
    if (
      !identity ||
      (panel &&
        (message.accountId !== identity.accountId ||
          message.connectionId !== identity.connectionId))
    ) {
      if (
        message.kind === "writingEnhancedCheck" ||
        message.kind === "writingEnhancedEligible"
      )
        return message.kind === "writingEnhancedEligible" ? false : null;
      throw new Error("Sign in to use enhanced checks.");
    }
    let site = "grove-extension-editor";
    if (!panel) {
      const origin = writingSenderOrigin(sender, host.runtime.id);
      if (!origin) throw new Error("Website access is unavailable.");
      site = origin;
    } else if (message.payload.target === "site") {
      const [tab] = await host.tabs.query({
        active: true,
        windowId: message.windowId,
      });
      if (!tab?.url || tab.incognito !== false || !/^https?:\/\//.test(tab.url))
        throw new Error("Open a website to change its enhanced checks.");
      site = new URL(tab.url).origin;
    }
    const key = `enhanced:${config.apiOrigin}:${identity.accountId}:${identity.connectionId}:${site}`;
    const verify = async () => {
      const current = (await session.get("identity")) as typeof identity;
      if (
        current?.accountId !== identity.accountId ||
        current?.connectionId !== identity.connectionId
      )
        throw new Error("Account changed. Reopen Grove.");
      if (
        site !== "grove-extension-editor" &&
        !(await host.permissions?.contains({
          origins: [writingSitePattern(site, config.target)],
        }))
      )
        throw new Error("Allow Grove on this website first.");
    };
    await verify();
    if (
      ["writingEnhancedState", "writingEnhancedConsent"].includes(message.kind)
    ) {
      const previousSettings = proofingSettingsPending.get(key);
      if (previousSettings?.writing)
        throw new Error("Enhanced settings are saving. Refresh to check.");
      if (!previousSettings && proofingSettingsPending.size >= 8)
        throw new Error("Please wait for the current settings change.");
      previousSettings?.abort.abort();
      settingsKey = key;
      settingsOperation = {
        writing: message.kind === "writingEnhancedConsent",
        abort: new AbortController(),
      };
      proofingSettingsPending.set(key, settingsOperation);
    }
    const currentSettings = () => {
      if (
        !settingsOperation ||
        proofingSettingsPending.get(key) !== settingsOperation
      )
        throw new Error("Enhanced settings changed. Refresh to check.");
      settingsOperation.abort.signal.throwIfAborted();
    };
    if (message.kind === "writingEnhancedState") {
      const consent = await client.proofingConsent(
        site,
        undefined,
        settingsOperation!.abort.signal,
      );
      await serial(async () => {
        await verify();
        currentSettings();
        await local.set(key, consent);
      });
      currentSettings();
      return { site, ...consent };
    }
    if (message.kind === "writingEnhancedConsent") {
      if (message.payload.expectedSite !== site)
        throw new Error("The website changed. Refresh to check.");
      const next = proofingConsentSchema.parse(message.payload.consent);
      abortProofing();
      // Fail closed even when a remote update's acceptance is uncertain.
      await serial(async () => {
        currentSettings();
        await local.remove(key);
      });
      const consent = await client.proofingConsent(
        site,
        next,
        settingsOperation!.abort.signal,
      );
      await serial(async () => {
        await verify();
        currentSettings();
        await local.set(key, consent);
      });
      currentSettings();
      await refreshWritingTabs();
      return { site, ...consent };
    }
    const mode = z.enum(["manual", "automatic"]).parse(message.payload.mode);
    if (proofingSettingsPending.get(key)?.writing)
      return message.kind === "writingEnhancedEligible" ? false : null;
    const cached = proofingConsentStatusSchema.safeParse(await local.get(key));
    if (
      !cached.success ||
      !cached.data.enabled ||
      cached.data.available === false ||
      (mode === "automatic" && !cached.data.automatic)
    )
      return message.kind === "writingEnhancedEligible" ? false : null;
    if (message.kind === "writingEnhancedEligible")
      return (await writing.read(identity.accountId)).settings.locale !== null;
    const input = proofingCheckSchema.parse(message.payload.input);
    z.uuid().parse(message.payload.id);
    const before = await writing.read(identity.accountId);
    const allowed = async () => {
      await verify();
      const current = await writing.read(identity.accountId);
      const settings =
        site === "grove-extension-editor"
          ? current.settings
          : writingSettingsFor(current, site);
      if (
        !sameWritingPreferences(current, before) ||
        proofingSettingsPending.get(key)?.writing ||
        !(await preferences()).enabled ||
        !settings.enabled ||
        settings.locale === null ||
        (mode === "automatic" && !settings.automatic)
      )
        throw new Error("Writing checks are paused.");
      return settings;
    };
    const settings = await allowed();
    // The authenticated background, never a page payload, chooses the locale.
    if (settings.locale === "en-US") delete input.locale;
    else input.locale = settings.locale ?? undefined;
    // Page code cannot override the user's disabled rules.
    for (const rule of Object.keys(input.rules) as (keyof typeof input.rules)[])
      input.rules[rule] =
        input.rules[rule] &&
        (rule === "spelling"
          ? settings.spelling
          : settings.grammar && settings.rules[rule]);
    pending.abort.signal.throwIfAborted();
    const result = await client.proofingCheck(
      site,
      mode,
      input,
      pending.abort.signal,
    );
    await allowed();
    pending.abort.signal.throwIfAborted();
    const currentConsent = proofingConsentStatusSchema.safeParse(
      await local.get(key),
    );
    if (
      !currentConsent.success ||
      currentConsent.data.enabled !== cached.data.enabled ||
      currentConsent.data.automatic !== cached.data.automatic ||
      currentConsent.data.available !== cached.data.available
    )
      throw new Error("Enhanced settings changed.");
    return result;
  } finally {
    if (
      settingsKey &&
      proofingSettingsPending.get(settingsKey) === settingsOperation
    )
      proofingSettingsPending.delete(settingsKey);
    if (proofingPending.get(owner) === pending) proofingPending.delete(owner);
  }
}
async function aiWriting(raw: unknown, sender: MessageSender, panel: boolean) {
  await ready;
  const message = z
    .object({
      kind: z.enum([
        "writingAIConsent",
        "writingAIRequest",
        "writingAIGet",
        "writingAICancel",
      ]),
      windowId: z.number().int().nonnegative().optional(),
      accountId: z.uuid().optional(),
      connectionId: z.uuid().optional(),
      binding: z.uuid().optional(),
      payload: z.unknown(),
    })
    .strict()
    .parse(raw);
  const identity = (await session.get("identity")) as
    | {
        accountId: string;
        connectionId: string;
        writingTools?: WritingAvailability;
      }
    | undefined;
  if (!identity)
    throw new Error("Connect Grove before using AI writing tools.");
  const origin = panel
    ? undefined
    : writingSenderOrigin(sender, host.runtime.id);
  const key = panel
    ? `writingPanel:${message.windowId}:${identity.connectionId}`
    : `writingBinding:${message.binding}`;
  let binding = (await session.get(key)) as WritingBinding | undefined;
  if (panel) {
    if (
      message.windowId === undefined ||
      message.accountId !== identity.accountId ||
      message.connectionId !== identity.connectionId
    )
      throw new Error("Account changed.");
    binding ??= {
      accountId: identity.accountId,
      connectionId: identity.connectionId,
      ids: [],
      createdAt: Date.now(),
    };
  } else if (
    !origin ||
    !sender.documentId ||
    !binding ||
    binding.origin !== origin ||
    binding.tabId !== sender.tab?.id ||
    binding.documentId !== sender.documentId ||
    !host.permissions ||
    !(await host.permissions.contains({
      origins: [writingSitePattern(origin, config.target)],
    }))
  )
    throw new Error("Website writing session changed. Select your text again.");
  if (
    !binding ||
    binding.accountId !== identity.accountId ||
    binding.connectionId !== identity.connectionId
  )
    throw new Error("Writing session expired. Select your text again.");
  const current = await writing.read(identity.accountId);
  const settings = origin
    ? writingSettingsFor(current, origin, (await preferences()).enabled)
    : effectiveWritingSettings(
        current.settings,
        {},
        (await preferences()).enabled,
      );
  const revoke =
    message.kind === "writingAIConsent" &&
    z.object({ accepted: z.boolean() }).parse(message.payload).accepted ===
      false;
  if (!settings.enabled || !settings.aiRewrites) {
    if (message.kind !== "writingAICancel" && !revoke)
      throw new Error("AI writing tools are off.");
  }
  if (message.kind === "writingAIConsent") {
    const input = z
      .object({ policy: z.string().max(100), accepted: z.boolean() })
      .strict()
      .parse(message.payload);
    return client.writingConsent(input.policy, input.accepted);
  }
  if (message.kind === "writingAIRequest") {
    const input = writingRequestSchema.parse(message.payload);
    if (Date.now() - binding.createdAt > 900000) {
      // Server-side work has reached its fixed expiry. A fresh explicit request
      // renews opaque ownership in the same authenticated document, not old text.
      binding = { ...binding, ids: [], active: [], createdAt: Date.now() };
    }
    if (!binding.ids.includes(input.id)) {
      while (binding.ids.length >= 20) {
        const finished = binding.ids.findIndex(
          (id) => !binding?.active?.includes(id),
        );
        if (finished < 0) break;
        binding.ids.splice(finished, 1);
      }
      if (binding.ids.length >= 20)
        throw new Error(
          "Wait for pending writing requests before generating more alternatives.",
        );
      // Persist only opaque ownership before remote acceptance; an uncertain POST
      // remains reconcilable through this exact ID, never a blind new request.
      binding.ids.push(input.id);
      await session.set(key, binding);
    }
    binding.active = [...new Set([...(binding.active ?? []), input.id])];
    await session.set(key, binding);
    const work = await client.writingRequest(input);
    if (
      !["queued", "processing", "backoff", "recovering"].includes(work.status)
    ) {
      binding.active = binding.active.filter((id) => id !== input.id);
      await session.set(key, binding);
    }
    return work;
  }
  const id = z.uuid().parse(message.payload);
  if (!binding.ids.includes(id))
    throw new Error("This request belongs to another writing session.");
  const work =
    message.kind === "writingAICancel"
      ? await client.cancelWriting(id)
      : await client.writingWork(id);
  if (
    message.kind === "writingAICancel" ||
    (work &&
      typeof work === "object" &&
      "status" in work &&
      !["queued", "processing", "backoff", "recovering"].includes(
        String(work.status),
      ))
  ) {
    binding.active = binding.active?.filter((active) => active !== id);
    await session.set(key, binding);
  }
  return work;
}
async function reviewForPanel(raw: unknown) {
  const input = z
    .object({
      kind: z.enum([
        "writingReviewGet",
        "writingReviewAction",
        "writingReviewView",
      ]),
      windowId: z.number().int().nonnegative(),
      accountId: z.uuid().optional(),
      connectionId: z.uuid().optional(),
      payload: reviewActionSchema.optional(),
    })
    .strict()
    .refine(
      (input) =>
        (input.kind === "writingReviewAction") ===
        (input.payload !== undefined),
      "Review actions need an exact action payload; reads accept none.",
    )
    .parse(raw);
  if (input.kind === "writingReviewView") {
    const key = `writingView:${input.windowId}`;
    const value = await session.get(key);
    await session.remove(key);
    return value === "writing" || value === "settings" ? value : null;
  }
  if (!(await preferences()).enabled || !host.tabs.sendMessage) return null;
  const [tab] = await host.tabs.query({
    active: true,
    windowId: input.windowId,
  });
  const origin =
    tab?.url && tab.id !== undefined
      ? writingSenderOrigin(
          { id: host.runtime.id, frameId: 0, tab, url: tab.url },
          host.runtime.id,
        )
      : null;
  if (
    !origin ||
    tab.id === undefined ||
    !(await host.permissions?.contains({
      origins: [writingSitePattern(origin, config.target)],
    }))
  )
    return null;
  const identity = (await session.get("identity")) as
    | { accountId?: string; connectionId?: string }
    | undefined;
  if (
    input.accountId !== identity?.accountId ||
    input.connectionId !== identity?.connectionId
  )
    return null;
  if (
    !writingSettingsFor(await writing.read(identity?.accountId), origin, true)
      .enabled
  )
    return null;
  const result = await host.tabs.sendMessage(tab.id, {
    kind: input.kind,
    ...(input.payload ? { payload: input.payload } : {}),
  });
  const [current] = await host.tabs.query({
    active: true,
    windowId: input.windowId,
  });
  const after = (await session.get("identity")) as typeof identity;
  if (
    current?.id !== tab.id ||
    current.url !== tab.url ||
    after?.accountId !== identity?.accountId ||
    after?.connectionId !== identity?.connectionId ||
    !(await preferences()).enabled ||
    !(await host.permissions?.contains({
      origins: [writingSitePattern(origin, config.target)],
    }))
  )
    return null;
  return result && typeof result === "object"
    ? { ...result, site: new URL(tab.url!).hostname }
    : null;
}

host.runtime.onMessage.addListener((message, sender, respond) => {
  const panel = trustedPanel(sender, host.runtime);
  if (!panel && !writingSenderOrigin(sender, host.runtime.id)) return false;
  // A local worker check must never hold the capture/auth/settings queue.
  const kind = (message as { kind?: string })?.kind;
  if (!panel && kind === "writingReviewOpen") {
    const parsed = z
      .object({
        kind: z.literal("writingReviewOpen"),
        payload: z.object({ view: z.enum(["writing", "settings"]) }).strict(),
      })
      .strict()
      .safeParse(message);
    if (!parsed.success) return false;
    // Opening a panel is not access to field text; invoke during the gesture.
    let opening: Promise<void>;
    try {
      opening = openNativePanel(config.target, host, sender.tab!.windowId!);
    } catch {
      respond({ ok: false });
      return false;
    }
    void Promise.all([
      opening,
      session.set(
        `writingView:${sender.tab!.windowId}`,
        parsed.data.payload.view,
      ),
    ]).then(
      async () => {
        await host.runtime
          .sendMessage({
            kind: "writingReviewNavigate",
            windowId: sender.tab!.windowId,
            view: parsed.data.payload.view,
          })
          .catch(() => {});
        respond({ ok: true, data: true });
      },
      () => respond({ ok: false }),
    );
    return true;
  }
  if (!panel && kind === "writingReviewChanged") {
    if (
      !z
        .object({ kind: z.literal("writingReviewChanged") })
        .strict()
        .safeParse(message).success
    )
      return false;
    void host.runtime
      .sendMessage({
        kind: "writingReviewChanged",
        windowId: sender.tab!.windowId,
      })
      .catch(() => {});
    respond({ ok: true, data: true });
    return false;
  }
  void (
    panel &&
    ["writingReviewGet", "writingReviewAction", "writingReviewView"].includes(
      kind ?? "",
    )
      ? reviewForPanel(message)
      : typeof kind === "string" && kind.startsWith("writingEnhanced")
        ? enhancedWriting(message, sender, panel)
        : typeof kind === "string" && kind.startsWith("writingAI")
          ? aiWriting(message, sender, panel)
          : !panel
            ? websiteWriting(message, sender)
            : kind === "writingCheck"
              ? localWriting(message)
              : serial(() => dispatch(message))
  ).then(
    (data) => respond({ ok: true, data }),
    (error) =>
      respond({
        ok: false,
        error: {
          code: error instanceof GroveError ? error.code : "unavailable",
          status: error instanceof GroveError ? error.status : 0,
          message:
            error instanceof z.ZodError
              ? "The request could not be verified."
              : error instanceof Error
                ? error.message
                : "Grove could not complete this request.",
        },
      }),
  );
  return true;
});
async function refreshWritingTabs() {
  if (!host.tabs.sendMessage) return;
  const tabs = await host.tabs.query({});
  await Promise.all(
    tabs
      .filter((tab) => tab.id !== undefined)
      .map((tab) =>
        host.tabs.sendMessage!(tab.id!, { kind: "writingRefresh" }).catch(
          () => {},
        ),
      ),
  );
}
async function syncWritingSites() {
  await writing.read();
  if (!host.scripting) {
    await refreshWritingTabs();
    return;
  }
  const registered = (
    await host.scripting.getRegisteredContentScripts()
  ).filter((script) => script.id.startsWith("grove-writing-"));
  if (registered.length)
    await host.scripting.unregisterContentScripts({
      ids: registered.map((script) => script.id),
    });
  await refreshWritingTabs();
}
host.permissions?.onRemoved.addListener(() => {
  void serial(async () => {
    await fenceWritingEffects(undefined, true);
    await syncWritingSites();
  }).catch(() => {});
});
host.storage.onChanged.addListener((changes, area) => {
  const before = changes.identity?.oldValue as
    | { accountId?: string; connectionId?: string }
    | undefined;
  const after = changes.identity?.newValue as typeof before;
  const identityChanged =
    !!changes.identity &&
    (before?.accountId !== after?.accountId ||
      before?.connectionId !== after?.connectionId);
  if (area === "session" && changes.identity && !identityChanged) {
    const tools =
      (
        changes.identity.newValue as
          | { writingTools?: WritingAvailability }
          | undefined
      )?.writingTools ?? unavailableWriting;
    void serial(async () => {
      const tabs = await host.tabs.query({});
      await Promise.all(
        tabs
          .filter((tab) => tab.id !== undefined)
          .map((tab) =>
            host.tabs
              .sendMessage?.(tab.id!, { kind: "writingToolsState", tools })
              .catch(() => {}),
          ),
      );
    }).catch(() => {});
  }
  if (
    (area === "local" &&
      (changes.preferences ||
        changes[writingBrowserKey] ||
        changes[legacyWritingBrowserKey] ||
        Object.keys(changes).some((key) =>
          key.startsWith("writing-words:"),
        ))) ||
    (area === "session" && identityChanged)
  ) {
    abortProofing();
    void serial(syncWritingSites).catch(() => {});
  }
});
async function menus() {
  enabled = (await preferences()).enabled;
  await host.contextMenus.removeAll();
  await host.action.setBadgeText({ text: enabled ? "" : "OFF" });
  await host.action.setBadgeBackgroundColor({ color: "#5e625e" });
  await host.action.setTitle({
    title: enabled ? "Open Grove" : "Grove is off — open to turn on",
  });
  if (!enabled) return;
  for (const [id, title, contexts] of [
    ["grove-capture-selection", "Save selection to Grove", ["selection"]],
    ["grove-capture-link", "Save link to Grove", ["link"]],
    ["grove-capture-page", "Save page link to Grove", ["page"]],
  ] as const)
    host.contextMenus.create({
      id,
      title,
      contexts: [...contexts],
      documentUrlPatterns: ["https://*/*", "http://*/*"],
    });
}
async function recordEntryError(id: number, message: string) {
  await session.set(`entryError:${id}`, message);
}
host.runtime.onInstalled.addListener(() => {
  void serial(() => ensureGrace(host.storage.local, host.storage.sync)).catch(
    () => {},
  );
  void serial(async () => {
    await syncWritingSites();
    for (const tab of await host.tabs.query({}))
      if (
        tab.id !== undefined &&
        tab.incognito === false &&
        tab.url &&
        /^https?:\/\//.test(tab.url)
      )
        await host.scripting
          ?.executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
          .catch(() => {});
  }).catch(() => {});
  void serial(menus).catch(() =>
    recordEntryError(
      0,
      "Browser menus could not be registered. Reload the extension.",
    ),
  );
});
host.runtime.onStartup.addListener(() => {
  void serial(menus).catch(() =>
    recordEntryError(
      0,
      "Browser menus could not be registered. Reload the extension.",
    ),
  );
});
host.action.onClicked.addListener((tab) => {
  const id = tab.windowId;
  if (id === undefined || tab.incognito !== false) return;
  try {
    void openNativePanel(config.target, host, id).catch(() =>
      recordEntryError(
        id,
        "The native panel could not be opened. Try the toolbar again.",
      ),
    );
  } catch {
    void recordEntryError(
      id,
      "Native panel unavailable in this browser version.",
    );
  }
});
host.contextMenus.onClicked.addListener((event, tab) => {
  const id = tab?.windowId;
  if (enabled === false || id === undefined || tab?.incognito !== false) return;
  // Open before any promise/network work so native gesture attribution survives.
  try {
    void openNativePanel(config.target, host, id).catch(() =>
      recordEntryError(
        id,
        "Open Grove from the toolbar to review the captured selection.",
      ),
    );
  } catch {
    void recordEntryError(
      id,
      "Open Grove from the toolbar to review this capture.",
    );
  }
  void serial(async () => {
    if (!(await preferences()).enabled) return;
    const capture =
      event.menuItemId === "grove-capture-page"
        ? {
            text: "",
            source: webCaptureSchema.parse({
              url: event.pageUrl ?? tab.url,
              title: tab.title ?? "",
              capturedAt: new Date().toISOString(),
            }),
          }
        : contextMenuCapture(event, tab, Date.now());
    if (!capture) return;
    const existing = await inbox(id);
    if (existing.length >= 5)
      throw new Error(
        "Five captures are waiting. Review or clear them before adding another.",
      );
    const identity = (await session.get("identity")) as
      | { accountId: string }
      | undefined;
    await session.set(inboxKey(id), [
      ...existing,
      {
        id: crypto.randomUUID(),
        ...capture,
        accountId: identity?.accountId ?? null,
        createdAt: Date.now(),
      },
    ]);
  }).catch((error) =>
    recordEntryError(
      id,
      error instanceof Error ? error.message : "Capture could not be prepared.",
    ),
  );
});
host.windows.onRemoved.addListener((id) => {
  void serial(async () => {
    await host.storage.session.remove([
      `draft:${id}`,
      inboxKey(id),
      `entryError:${id}`,
    ]);
  });
});
// Restore persisted controls whenever an MV3 worker/event page is resumed.
void serial(menus).catch(() =>
  recordEntryError(
    0,
    "Browser controls could not be updated. Reopen Grove to check its state.",
  ),
);
void serial(syncWritingSites).catch(() => {});

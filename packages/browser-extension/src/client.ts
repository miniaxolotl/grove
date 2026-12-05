import { z } from "zod";
import {
  proofingConsentStatusSchema,
  proofingResultSchema,
  type ProofingConsent,
  type ProofingCheck,
} from "@lib/shared/proofing-contract";
import {
  shareEnableSchema,
  type ShareEnable,
  type ShareState,
} from "@lib/shared/sharing";
import {
  writingAvailabilitySchema,
  hasCurrentWritingConsent,
  type WritingAvailability,
  type WritingRequest,
  type WritingWork,
} from "@lib/shared/writing-assistance";
import { ApiClient } from "@lib/integration-core";
import { GroveError, memorySchema, type Memory } from "@lib/shared/contracts";
import { type WebCapture } from "@lib/shared/web-capture";
import {
  createCaptureDraft,
  readCaptureDraft,
  editCaptureDraft,
  followCaptureSource,
  formatCaptureDraft,
  prepareCaptureSave,
  settleCaptureSave,
  type CaptureDraft,
  type CaptureScope,
} from "./drafts.ts";
import type { Store } from "./oauth.ts";

const identitySchema = z.object({
  accountId: z.uuid(),
  connectionId: z.uuid(),
  capabilities: z.array(z.string()),
  writingTools: writingAvailabilitySchema.optional(),
  grant: z.object({
    personal: z.boolean(),
    allProjects: z.boolean(),
    projectIds: z.array(z.uuid()),
    sharingEnabled: z.boolean().default(false),
  }),
});
type Identity = z.infer<typeof identitySchema>;
type Auth = {
  bearer(): Promise<string>;
  signIn(): Promise<string>;
  invalidateCredentials(scope: "all" | "tokens"): Promise<void>;
};
export type NotebookPage = {
  items: { id: string; name: string; parentId: string | null }[];
  nextCursor: string | null;
};
type Pending = { operationId: string; scope: CaptureScope; createdAt: number };
const pendingSchema = z.array(
  z.object({
    operationId: z.uuid(),
    scope: z.object({
      origin: z.string(),
      accountId: z.uuid(),
      connectionId: z.uuid(),
    }),
    createdAt: z.number(),
  }),
);

export class ExtensionClient {
  readonly api: ApiClient;
  async proofingConsent(
    site: string,
    next?: ProofingConsent,
    signal?: AbortSignal,
  ) {
    return proofingConsentStatusSchema.parse(
      await this.api.request("/v1/browser/proofing/consent", {
        method: next ? "PUT" : "POST",
        body: { site, ...next },
        signal,
      }),
    );
  }
  async proofingCheck(
    site: string,
    mode: "manual" | "automatic",
    input: ProofingCheck,
    signal: AbortSignal,
  ) {
    return proofingResultSchema.parse(
      await this.api.request("/v1/browser/proofing/check?explanations=1", {
        body: { site, mode, ...input },
        signal,
      }),
    );
  }
  constructor(
    readonly config: { apiOrigin: string; siteOrigin: string },
    private local: Store,
    private session: Store,
    readonly oauth: Auth,
  ) {
    this.api = new ApiClient(config.apiOrigin, () => oauth.bearer());
  }
  private scope(identity: Identity): CaptureScope {
    return {
      origin: this.config.apiOrigin,
      accountId: identity.accountId,
      connectionId: identity.connectionId,
    };
  }
  private async identity(fresh = true): Promise<Identity> {
    if (!fresh) {
      const stored = identitySchema.safeParse(
        await this.session.get("identity"),
      );
      if (stored.success) return stored.data;
    }
    const identity = identitySchema.parse(
      await this.api.request("/v1/browser/connect", { body: {} }),
    );
    await this.session.set("identity", identity);
    return identity;
  }
  private need(identity: Identity, capability: string) {
    if (!identity.capabilities.includes(capability))
      throw new Error(
        `Approve ${capability === "memory:read" ? "reading" : "saving"} in Grove Connections first.`,
      );
  }
  private async draft(
    windowId: number,
    identity: Identity,
  ): Promise<CaptureDraft> {
    const key = `draft:${windowId}`,
      scope = this.scope(identity);
    const current = readCaptureDraft(
      await this.session.get(key),
      scope,
      Date.now(),
    );
    if (current) return current;
    const remembered = await this.local.get(
      `destination:${this.config.apiOrigin}:${identity.accountId}`,
    );
    const choice = z.uuid().nullable().safeParse(remembered);
    const projectId = choice.success
      ? choice.data
      : !identity.grant.personal && identity.grant.projectIds.length === 1
        ? identity.grant.projectIds[0]
        : null;
    const draft = createCaptureDraft({
      scope,
      projectId,
      text: "",
      now: Date.now(),
    });
    await this.session.set(key, draft);
    return draft;
  }
  private async pending(scope: CaptureScope): Promise<Pending[]> {
    const values = pendingSchema.safeParse(await this.local.get("pending"));
    const records = (values.success ? values.data : [])
      .filter((item) => item.createdAt > Date.now() - 7 * 86400000)
      .slice(-10);
    await this.local.set("pending", records);
    return records.filter(
      (item) =>
        item.scope.origin === scope.origin &&
        item.scope.accountId === scope.accountId &&
        item.scope.connectionId === scope.connectionId,
    );
  }
  private async addPending(draft: CaptureDraft) {
    const all = pendingSchema.safeParse(await this.local.get("pending"));
    const records = (all.success ? all.data : [])
      .filter(
        (item) =>
          item.createdAt > Date.now() - 7 * 86400000 &&
          item.operationId !== draft.save!.request.operationId,
      )
      .slice(-9);
    await this.local.set("pending", [
      ...records,
      {
        operationId: draft.save!.request.operationId,
        scope: draft.scope,
        createdAt: Date.now(),
      },
    ]);
  }
  private async removePending(id: string) {
    const values = pendingSchema.safeParse(await this.local.get("pending"));
    if (values.success)
      await this.local.set(
        "pending",
        values.data.filter((item) => item.operationId !== id),
      );
  }
  async state(windowId: number) {
    const identity = await this.identity();
    const approved = identity.capabilities.some(
      (cap) => cap === "memory:read" || cap === "memory:write",
    );
    const notebooks = identity.capabilities.includes("memory:read")
      ? await this.notebooks()
      : { items: [], nextCursor: null };
    return {
      identity,
      notebooks,
      draft: approved ? await this.draft(windowId, identity) : null,
      pending: await this.pending(this.scope(identity)),
      siteOrigin: this.config.siteOrigin,
      apiOrigin: this.config.apiOrigin,
    };
  }
  async login(windowId: number) {
    await this.oauth.signIn();
    return this.state(windowId);
  }
  async writingConsent(
    policy: string,
    accepted: boolean,
  ): Promise<WritingAvailability> {
    const result = writingAvailabilitySchema.parse(
      await this.api.request("/v1/browser/writing/consent", {
        body: { policy, accepted },
      }),
    );
    const current = await this.identity(false);
    await this.session.set("identity", { ...current, writingTools: result });
    return result;
  }
  async writingRequest(input: WritingRequest): Promise<WritingWork> {
    if (
      input.context &&
      !hasCurrentWritingConsent(
        identitySchema.parse(await this.session.get("identity")).writingTools,
      )
    )
      throw new Error(
        "Review current AI context consent before generating alternatives.",
      );
    return this.api.request("/v1/browser/writing/requests", { body: input });
  }
  async writingWork(id: string): Promise<WritingWork> {
    return this.api.request(`/v1/browser/writing/requests/${id}`);
  }
  async cancelWriting(
    id: string,
  ): Promise<{ id: string; status: "cancelled" }> {
    return this.api.request(`/v1/browser/writing/requests/${id}/cancel`, {
      body: {},
    });
  }
  async logout() {
    await this.oauth.invalidateCredentials("tokens");
    await this.session.remove("identity");
  }
  async notebooks(cursor?: string): Promise<NotebookPage> {
    return this.api.request("/v1/tools/notebooks", {
      body: { limit: 100, ...(cursor ? { cursor } : {}) },
    });
  }
  async edit(
    windowId: number,
    changes: {
      text?: string;
      projectId?: string | null;
      source?: WebCapture | null;
      textOrigin?: "authored" | "quoted";
    },
  ) {
    const identity = await this.identity(false),
      draft = await this.draft(windowId, identity);
    const result = editCaptureDraft(
      draft,
      this.scope(identity),
      changes,
      Date.now(),
    );
    await this.session.set(`draft:${windowId}`, result);
    if (changes.projectId !== undefined)
      await this.local.set(
        `destination:${this.config.apiOrigin}:${identity.accountId}`,
        changes.projectId,
      );
    return result;
  }
  async clear(windowId: number) {
    const identity = await this.identity(false),
      draft = await this.draft(windowId, identity);
    if (draft.save && ["saving", "uncertain"].includes(draft.save.status))
      throw new Error(
        "Reconcile or retry the previous save before discarding its draft.",
      );
    await this.session.remove(`draft:${windowId}`);
    return this.draft(windowId, identity);
  }
  async followSource(windowId: number, source: WebCapture | null) {
    // No refresh/network: page metadata is not disclosed before an explicit save.
    const identity = identitySchema.parse(await this.session.get("identity"));
    if (
      !identity.capabilities.some((cap) =>
        ["memory:read", "memory:write"].includes(cap),
      )
    )
      throw new Error(
        "Choose notebook access in Grove before using page details.",
      );
    const draft = await this.draft(windowId, identity);
    const result = followCaptureSource(
      draft,
      this.scope(identity),
      source,
      Date.now(),
    );
    if (result !== draft) await this.session.set(`draft:${windowId}`, result);
    return result;
  }
  async save(windowId: number, expectedReceipt?: string) {
    const identity = await this.identity();
    this.need(identity, "memory:write");
    let draft = await this.draft(windowId, identity);
    if (
      expectedReceipt !== undefined &&
      (draft.save?.status !== "saved" ||
        draft.save.request.operationId !== expectedReceipt)
    )
      throw new Error(
        "The saved receipt has changed. Review the current draft.",
      );
    if (
      draft.save?.status === "saved" &&
      draft.save.request.content === formatCaptureDraft(draft) &&
      draft.save.request.projectId === draft.projectId &&
      JSON.stringify(draft.save.request.provenance) ===
        JSON.stringify(draft.source)
    )
      return { identity, draft };
    const ambiguous =
      !!draft.save && ["saving", "uncertain"].includes(draft.save.status);
    const operationId =
      draft.save && draft.save.status !== "saved"
        ? draft.save.request.operationId
        : crypto.randomUUID();
    draft = prepareCaptureSave(
      draft,
      this.scope(identity),
      operationId,
      Date.now(),
    );
    await this.session.set(`draft:${windowId}`, draft);
    await this.addPending(draft);
    try {
      const note = memorySchema.parse(
        await this.api.request("/v1/browser/captures", {
          body: draft.save!.request,
        }),
      );
      if (draft.save!.request.id && note.id !== draft.save!.request.id)
        throw new Error("The save response does not match this note.");
      draft = settleCaptureSave(
        draft,
        this.scope(identity),
        operationId,
        {
          status: "saved",
          noteId: note.id,
          version: note.version,
          indexing: note.indexing,
        },
        Date.now(),
      );
      await this.session.set(`draft:${windowId}`, draft);
      await this.removePending(operationId);
      return { identity, draft };
    } catch (error) {
      // A guarded update the server definitively refused (wrong note, version
      // fence, deleted or expired target) is rejected, not unknown: the note
      // was never written by this attempt.
      const rejected =
        !ambiguous &&
        error instanceof GroveError &&
        [400, 403, 404, 409, 410, 413, 422, 429].includes(error.status);
      draft = settleCaptureSave(
        draft,
        this.scope(identity),
        operationId,
        { status: rejected ? "failed" : "uncertain" },
        Date.now(),
      );
      await this.session.set(`draft:${windowId}`, draft);
      if (rejected) await this.removePending(operationId);
      throw error;
    }
  }
  async reconcile(windowId: number, operationId: string) {
    const identity = await this.identity();
    this.need(identity, "memory:read");
    if (
      !(await this.pending(this.scope(identity))).some(
        (item) => item.operationId === operationId,
      )
    )
      throw new Error("Capture receipt is outside this connection.");
    const outcome = await this.api.request<{
      status: "saved";
      noteId: string;
      version: number;
      indexing: Memory["indexing"];
    }>(`/v1/browser/captures/${operationId}`);
    const draft = await this.draft(windowId, identity);
    if (
      draft.save?.request.operationId === operationId &&
      draft.save.status !== "saved"
    )
      await this.session.set(
        `draft:${windowId}`,
        settleCaptureSave(
          draft,
          this.scope(identity),
          operationId,
          outcome,
          Date.now(),
        ),
      );
    await this.removePending(operationId);
    return outcome;
  }
  async search(input: { query: string; cursor?: string }) {
    const identity = await this.identity();
    this.need(identity, "memory:read");
    return this.api.request<{ items: Memory[]; nextCursor: string | null }>(
      "/v1/memories/search",
      {
        body: {
          ...input,
          status: "active",
          limit: 20,
          ...(input.query ? { sort: "relevance" } : {}),
        },
      },
    );
  }
  async read(id: string) {
    z.uuid().parse(id);
    const note = memorySchema.parse(
      await this.api.request(`/v1/memories/${id}`),
    );
    if (
      note.status !== "active" ||
      (note.expiresAt && Date.parse(note.expiresAt) <= Date.now())
    )
      throw new Error("This note is unavailable. Refresh the search results.");
    return note;
  }
  private async sharingIdentity() {
    const identity = await this.identity();
    this.need(identity, "memory:read");
    if (!identity.grant.sharingEnabled)
      throw new GroveError(
        "sharing_permission_required",
        "Approve sharing links in Grove first.",
        403,
      );
    return identity;
  }
  async sharing(id: string): Promise<ShareState> {
    z.uuid().parse(id);
    await this.sharingIdentity();
    return this.api.request(`/v1/memories/${id}/share`);
  }
  private async shareMutation(
    id: string,
    path: string,
    method: string,
    input: object,
  ): Promise<ShareState> {
    z.uuid().parse(id);
    const identity = await this.sharingIdentity();
    const key = `share-operation:${this.config.apiOrigin}:${identity.accountId}:${identity.connectionId}:${id}`;
    const fingerprint = JSON.stringify({ path, method, input });
    const stored = z
      .object({ fingerprint: z.string(), operationId: z.uuid() })
      .safeParse(await this.session.get(key));
    const operationId =
      stored.success && stored.data.fingerprint === fingerprint
        ? stored.data.operationId
        : crypto.randomUUID();
    await this.session.set(key, { fingerprint, operationId });
    const result = await this.api.request<ShareState>(path, {
      method,
      body: { ...input, operationId },
    });
    await this.session.remove(key);
    return result;
  }
  async publish(id: string, input: Omit<ShareEnable, "operationId">) {
    const body = shareEnableSchema.omit({ operationId: true }).parse(input);
    return this.shareMutation(
      id,
      `/v1/memories/${z.uuid().parse(id)}/share`,
      "POST",
      body,
    );
  }
  async unshare(id: string, shareId: string, expectedVersion: number) {
    z.number().int().positive().parse(expectedVersion);
    return this.shareMutation(
      id,
      `/v1/shares/${z.uuid().parse(shareId)}`,
      "DELETE",
      { expectedVersion },
    );
  }
}

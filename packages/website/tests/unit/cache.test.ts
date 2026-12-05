import { afterEach, test } from "node:test";
import { expect } from "@playwright/test";
import {
  InfiniteQueryObserver,
  QueryObserver,
  type Query,
} from "@tanstack/react-query";
import type { GroveLinkPreview } from "@lib/shared/internal-links";
import type { Memory, MemoryList } from "@lib/shared/contracts";
import { WorkspaceCache, workspaceKeys } from "../../src/lib/workspace-cache";
import { DashboardApiError, type api } from "../../src/lib/dashboard-api";
import { operationForRequest } from "../../src/lib/analytics-policy";
import { CommentDrafts } from "../../src/lib/comment-drafts";

const note: Memory = {
  id: "00000000-0000-4000-a000-000000000001",
  projectId: null,
  content: "Original note",
  kind: "fact",
  status: "active",
  version: 1,
  source: { agent: "website" },
  taskId: null,
  expiresAt: null,
  purgeAt: null,
  createdAt: "2026-10-21T10:00:00Z",
  updatedAt: "2026-10-21T10:00:00Z",
  indexing: "ready",
};
const caches: WorkspaceCache[] = [];
const queries = new Set<Query>();
function cacheWith(
  handler: (...args: Parameters<typeof api>) => Promise<unknown>,
  denied?: () => void,
) {
  const cache = new WorkspaceCache(handler as typeof api, denied);
  cache.client.getQueryCache().subscribe((event) => {
    if (event.type === "added") queries.add(event.query);
  });
  caches.push(cache);
  return cache;
}
afterEach(async () => {
  caches.splice(0).forEach((cache) => cache.dispose());
  // Removed queries can finish cancellation after client.clear() and schedule a
  // final GC timeout. Await them and destroy those detached queries as well.
  await Promise.all([...queries].map((query) => query.cancel()));
  queries.forEach((query) => query.destroy());
  queries.clear();
});

const preview: GroveLinkPreview = {
  kind: "note",
  id: note.id,
  title: "Private linked title",
  excerpt: "A bounded excerpt",
  version: 1,
  expiresAt: null,
};
const previewTarget = { kind: "note" as const, id: note.id };

test("comment drafts clear for a denied note and on session disposal", async () => {
  const cache = cacheWith(async () => {
    throw new DashboardApiError("forbidden", "Unavailable", 403);
  });
  const drafts = CommentDrafts.forWorkspace(cache);
  drafts.set(note.id, "thread", "Held reply");
  drafts.set("other", "thread", "Other reply");
  await expect(
    cache.api(`/memories/${note.id}/comments`),
  ).rejects.toMatchObject({ status: 403 });
  expect(drafts.get(note.id, "thread")).toBeUndefined();
  expect(drafts.get("other", "thread")?.text).toBe("Other reply");
  cache.dispose();
  expect(drafts.get("other", "thread")).toBeUndefined();
});

test("explicit access checks bypass fresh snapshots without cancelling shared readers", async () => {
  let reads = 0;
  const held = Promise.withResolvers<unknown>();
  const cache = cacheWith(async () => {
    reads++;
    return reads === 2 ? held.promise : { version: reads };
  });
  expect(await cache.api("/conversations/test")).toEqual({ version: 1 });
  expect(await cache.api("/conversations/test")).toEqual({ version: 1 });
  const fresh = cache.readFresh("/conversations/test");
  expect(reads).toBe(2);
  expect(await cache.api("/conversations/test")).toEqual({ version: 1 });
  held.resolve({ version: 2 });
  expect(await fresh).toEqual({ version: 2 });
  // Access checks do not silently publish evidence into another reader's cache.
  expect(await cache.api("/conversations/test")).toEqual({ version: 1 });
});

test("link previews are on-demand, deduplicated and cancelled when their last reader closes", async () => {
  const held = Promise.withResolvers<GroveLinkPreview>();
  let calls = 0,
    signal: AbortSignal | undefined;
  const cache = cacheWith(async (_path, _body, _method, requestSignal) => {
    calls++;
    signal = requestSignal;
    return held.promise;
  });
  const options = cache.linkPreview(previewTarget);
  expect(calls).toBe(0);
  const first = new QueryObserver(cache.client, options);
  const second = new QueryObserver(cache.client, options);
  const stopFirst = first.subscribe(() => {});
  const stopSecond = second.subscribe(() => {});
  expect(calls).toBe(1);
  stopFirst();
  expect(signal?.aborted).toBe(false);
  stopSecond();
  expect(signal?.aborted).toBe(true);
  held.resolve(preview);
  await expect
    .poll(() => cache.client.getQueryData(options.queryKey))
    .toBeUndefined();
});

test("note edits clear both current and exact-revision preview metadata without fetching closed previews", async () => {
  const paths: string[] = [];
  const cache = cacheWith(async (path) => {
    paths.push(path);
    return path === "/memories" ? { ...note, version: 2 } : preview;
  });
  const current = cache.linkPreview(previewTarget);
  const revision = cache.linkPreview({ ...previewTarget, revision: 1 });
  await cache.client.fetchQuery(current);
  await cache.client.fetchQuery(revision);
  expect(paths).toEqual([
    `/link-previews/note/${note.id}`,
    `/link-previews/note/${note.id}?revision=1`,
  ]);
  await cache.api("/memories", { id: note.id });
  expect(cache.client.getQueryData(current.queryKey)).toBeNull();
  expect(cache.client.getQueryData(revision.queryKey)).toBeNull();
  expect(paths).toHaveLength(3);
});

test("deletion cancels held previews and prevents late metadata from returning", async () => {
  const held = Promise.withResolvers<GroveLinkPreview>();
  const cache = cacheWith(async (path) =>
    path === "/memories/delete"
      ? { results: [{ id: note.id, outcome: "deleted" }] }
      : held.promise,
  );
  const options = cache.linkPreview(previewTarget);
  const read = cache.client.fetchQuery(options).catch(() => null);
  await cache.api("/memories/delete", {
    items: [{ id: note.id, expectedVersion: 1 }],
  });
  held.resolve(preview);
  await read;
  expect(cache.client.getQueryData(options.queryKey)).toBeNull();
  expect(await cache.client.fetchQuery(options)).toBeNull();
});

test("preview access denial clears sibling revision metadata but does not delete an archived note", async () => {
  let denied = false;
  const cache = cacheWith(async () => {
    if (denied) throw new DashboardApiError("not_found", "Unavailable", 404);
    return preview;
  });
  cache.client.setQueryData(workspaceKeys.note(note.id), {
    ...note,
    status: "archived",
  });
  const current = cache.linkPreview(previewTarget);
  const revision = cache.linkPreview({ ...previewTarget, revision: 1 });
  await cache.client.fetchQuery(current);
  await cache.client.fetchQuery(revision);
  denied = true;
  await cache.client.fetchQuery({ ...current, staleTime: 0 }).catch(() => null);
  expect(cache.client.getQueryData(current.queryKey)).toBeNull();
  expect(cache.client.getQueryData(revision.queryKey)).toBeNull();
  expect(cache.client.getQueryData(workspaceKeys.note(note.id))).toEqual({
    ...note,
    status: "archived",
  });
});

test("notebook mutations clear notebook previews, while unrelated note edits preserve them", async () => {
  const id = "00000000-0000-4000-a000-000000000010";
  const cache = cacheWith(async (path) =>
    path.startsWith("/link-previews/")
      ? { ...preview, id, kind: "notebook", excerpt: null }
      : path === "/memories"
        ? note
        : { id, name: "Renamed", version: 2 },
  );
  const options = cache.linkPreview({ kind: "notebook", id });
  await cache.client.fetchQuery(options);
  await cache.api("/memories", { id: note.id });
  expect(cache.client.getQueryData(options.queryKey)?.title).toBe(
    preview.title,
  );
  await cache.api(`/projects/${id}`, { name: "Renamed" }, "PATCH");
  expect(cache.client.getQueryData(options.queryKey)).toBeNull();
});

test("preview expiry clears metadata without a cached note detail and rejects an already expired response", async () => {
  const cache = cacheWith(async () => ({
    ...preview,
    expiresAt: new Date(Date.now() + 150).toISOString(),
  }));
  const options = cache.linkPreview(previewTarget);
  await cache.client.fetchQuery(options);
  expect(cache.client.getQueryData(options.queryKey)?.title).toBe(
    preview.title,
  );
  await expect
    .poll(() => cache.client.getQueryData(options.queryKey))
    .toBeNull();
  const expired = cacheWith(async () => ({
    ...preview,
    expiresAt: new Date(Date.now() - 1).toISOString(),
  }));
  expect(
    await expired.client.fetchQuery(expired.linkPreview(previewTarget)),
  ).toBeNull();
});

test("session teardown fences held preview reads and a new cache cannot reuse their metadata", async () => {
  const held = Promise.withResolvers<GroveLinkPreview>();
  const cache = cacheWith(async () => held.promise);
  const options = cache.linkPreview(previewTarget);
  const read = cache.client.fetchQuery(options).catch(() => null);
  cache.dispose();
  held.resolve(preview);
  await read;
  expect(cache.client.getQueryCache().getAll()).toHaveLength(0);
  const replacement = cacheWith(async () => null);
  expect(replacement.client.getQueryData(options.queryKey)).toBeUndefined();
});

test("note arrangement refreshes only its custom scope and export status, not source snapshots", async () => {
  const cache = cacheWith(async (path) =>
    path.endsWith("/organize")
      ? { id: note.id, state: "b".repeat(64), undo: {} }
      : { items: [note], nextCursor: null, orderState: "a".repeat(64) },
  );
  const all = cache.notes({ sort: "custom" });
  const unfiled = cache.notes({ sort: "custom", projectId: null });
  const titled = cache.notes({ sort: "title_asc" });
  for (const options of [all, unfiled, titled])
    await cache.client.fetchInfiniteQuery(options);
  cache.client.setQueryData(workspaceKeys.resource("/tasks"), { items: [] });
  cache.client.setQueryData(workspaceKeys.note(note.id), note);
  await cache.api(`/memories/${note.id}/organize`, {
    expectedState: "a".repeat(64),
    expectedVersion: note.version,
    operationId: "77770000-0000-4000-a000-000000000001",
  });
  expect(cache.client.getQueryState(all.queryKey)?.isInvalidated).toBe(true);
  expect(cache.client.getQueryState(unfiled.queryKey)?.isInvalidated).toBe(
    false,
  );
  expect(cache.client.getQueryState(titled.queryKey)?.isInvalidated).toBe(
    false,
  );
  expect(
    cache.client.getQueryState(workspaceKeys.resource("/tasks"))?.isInvalidated,
  ).toBe(true);
  expect(
    cache.client.getQueryState(workspaceKeys.note(note.id))?.isInvalidated,
  ).toBe(false);
  expect(cache.client.getQueryData(workspaceKeys.note(note.id))).toEqual(note);
});

test("tool defaults reconcile authoritative choices and fence a held stale read", async () => {
  const original = { exa: true, tavily: false, organize: true };
  const held = Promise.withResolvers<unknown>();
  let hold = false;
  const cache = cacheWith(async (_path, _body, method) => {
    if (method === "PATCH") return { defaults: { ...original, exa: false } };
    return hold
      ? held.promise
      : { defaults: original, available: original, dailyCalls: 20 };
  });
  await cache.fetch("/ask-tools");
  hold = true;
  const stale = cache.client
    .fetchQuery({ ...cache.resource("/ask-tools"), staleTime: 0 })
    .catch(() => "cancelled");
  await cache.api("/ask-tools", { exa: false }, "PATCH");
  held.resolve({ defaults: original });
  await stale;
  expect(
    cache.client.getQueryData(workspaceKeys.resource("/ask-tools")),
  ).toEqual({
    defaults: { ...original, exa: false },
    available: original,
    dailyCalls: 20,
  });
});

test("chat creation waits for durable tool saves even after its original view unmounts", async () => {
  const saved = Promise.withResolvers<unknown>();
  const paths: string[] = [];
  const cache = cacheWith(async (path) => {
    paths.push(path);
    return path === "/ask-tools" ? saved.promise : { id: "new", turns: [] };
  });
  const write = cache.api("/ask-tools", { exa: false }, "PATCH");
  const create = cache.api("/conversations", { id: "new" });
  await expect.poll(() => paths.length).toBe(1);
  expect(paths).toEqual(["/ask-tools"]);
  saved.resolve({ defaults: { exa: false, tavily: false, organize: true } });
  await Promise.all([write, create]);
  expect(paths).toEqual(["/ask-tools", "/conversations"]);
});

test("saved tool defaults refresh in another account-owned tab", async () => {
  let defaults = { exa: true, tavily: false, organize: true };
  const transport = async (_path: string, _body?: unknown, method?: string) => {
    if (method === "PATCH") defaults = { ...defaults, exa: false };
    return { defaults, available: { exa: true, tavily: true, organize: true } };
  };
  const first = cacheWith(transport),
    second = cacheWith(transport);
  const account = `tools-${crypto.randomUUID()}`;
  first.start(account);
  second.start(account);
  await Promise.all([first.fetch("/ask-tools"), second.fetch("/ask-tools")]);
  await first.api("/ask-tools", { exa: false }, "PATCH");
  await expect
    .poll(
      () =>
        second.client.getQueryState(workspaceKeys.resource("/ask-tools"))
          ?.isInvalidated,
    )
    .toBe(true);
  expect(
    (await second.fetch<{ defaults: typeof defaults }>("/ask-tools")).defaults
      .exa,
  ).toBe(false);
});

test("history search is a read and deleting a conversation prunes all cached history pages", async () => {
  let reads = 0;
  const cache = cacheWith(async (path) => {
    if (path === "/conversations/search") {
      reads++;
      return {
        items: [{ id: "deleted", title: "Private history" }, { id: "kept" }],
        nextCursor: null,
      };
    }
    if (path === "/conversations/deleted") return { deleted: true };
    throw new Error(`Unexpected ${path}`);
  });
  const key = [
    ...workspaceKeys.resource("/conversations/search", { query: "" }),
    "pages",
  ];
  await cache.client.fetchInfiniteQuery({
    queryKey: key,
    initialPageParam: null,
    queryFn: () => cache.api("/conversations/search", { query: "" }),
    getNextPageParam: () => null,
  });
  expect(reads).toBe(1);
  await cache.api("/conversations/deleted", undefined, "DELETE");
  expect(cache.client.getQueryData(key)).toMatchObject({
    pages: [{ items: [{ id: "kept" }] }],
  });
  expect(JSON.stringify(cache.client.getQueryData(key))).not.toContain(
    "Private history",
  );
});

for (const action of ["archive", "delete"] as const) {
  test(`notebook ${action} prunes cached sources and fences held reads across the entire subtree`, async () => {
    const projectId = "00000000-0000-4000-a000-000000000010";
    const childId = "00000000-0000-4000-a000-000000000011";
    const scoped = { ...note, projectId: childId };
    const response = Promise.withResolvers<unknown>();
    let hold = false;
    const cache = cacheWith(async (path) => {
      if (path.endsWith(`/${action}`))
        return { action, projectIds: [projectId, childId] };
      if (path === "/memories/search")
        return hold ? response.promise : { items: [scoped], nextCursor: null };
      if (path === "/projects") return [{ id: projectId }, { id: childId }];
      if (path === "/ask") return { status: "search", sources: [scoped] };
      throw new Error(`Unexpected ${path}`);
    });
    await cache.client.fetchInfiniteQuery(cache.notes());
    await cache.fetch("/projects");
    await cache.fetch("/ask", { mode: "search", query: "original" });
    hold = true;
    const held = cache.client
      .fetchInfiniteQuery({
        ...cache.notes({ projectId: childId }),
        staleTime: 0,
      })
      .catch(() => "cancelled");
    await cache.api(`/projects/${projectId}/${action}`, {
      operationId: "fixture",
    });
    response.resolve({ items: [scoped], nextCursor: null });
    await held;
    expect(cache.client.getQueryData(workspaceKeys.note(note.id))).toBeNull();
    expect(
      cache.client.getQueryData(workspaceKeys.resource("/projects")),
    ).toEqual([]);
    expect(
      cache.client.getQueryData(
        workspaceKeys.resource("/ask", { mode: "search", query: "original" }),
      ),
    ).toMatchObject({ sources: [] });
    const pages = cache.client.getQueryData<{ pages: { items: Memory[] }[] }>(
      cache.notes().queryKey,
    );
    expect(pages?.pages.flatMap((page) => page.items)).toEqual([]);
  });
}

test("shared misses survive one subscriber leaving, and the final departure cancels transport", async () => {
  let reads = 0;
  let signal: AbortSignal | undefined;
  const response = Promise.withResolvers<unknown>();
  const cache = cacheWith(async (_path, _body, _method, abort) => {
    reads++;
    signal = abort;
    return response.promise;
  });
  const first = new AbortController(),
    second = new AbortController();
  const a = cache
    .fetch("/projects", undefined, first.signal)
    .catch((error) => error.name);
  const b = cache.fetch("/projects", undefined, second.signal);
  first.abort();
  expect(await a).toBe("AbortError");
  expect(signal?.aborted).toBe(false);
  response.resolve([{ id: "shared" }]);
  expect(await b).toEqual([{ id: "shared" }]);
  expect(reads).toBe(1);
  await cache.fetch("/projects");
  expect(reads).toBe(1);

  const final = new AbortController();
  const held = cacheWith(async (_path, _body, _method, abort) => {
    signal = abort;
    return new Promise(() => {});
  });
  const pending = held
    .fetch("/projects", undefined, final.signal)
    .catch((error) => error.name);
  final.abort();
  expect(await pending).toBe("AbortError");
  expect(signal?.aborted).toBe(true);
});

test("list snapshots seed details without duplicate reads; scope and pagination keys remain distinct", async () => {
  const requests: unknown[] = [];
  const cache = cacheWith(async (_path, body) => {
    requests.push(body);
    return { items: [note], nextCursor: null };
  });
  await cache.client.fetchInfiniteQuery(cache.notes());
  expect(await cache.client.fetchQuery(cache.note(note.id))).toEqual(note);
  await cache.client.fetchInfiniteQuery(
    cache.notes({ status: "active", limit: 30, query: "  " }),
  );
  expect(requests).toHaveLength(1);
  await cache.client.fetchInfiniteQuery(cache.notes({ projectId: null }));
  await cache.client.fetchInfiniteQuery(cache.notes({ limit: 8 }));
  expect(requests).toHaveLength(3);
  expect(requests[0]).not.toHaveProperty("projectId", null);
  expect(requests[1]).toHaveProperty("projectId", null);
});

test("relationship pages normalize graph scopes and review invalidates only their resource family", async () => {
  let reads = 0;
  const cache = cacheWith(async (path) => {
    if (path === "/relationships/search") {
      reads++;
      return { items: [], nextCursor: null, status: "ready" };
    }
    return {};
  });
  const options = cache.relationships({
    level: "note",
    endpointIds: ["b", "a"],
  });
  await cache.client.fetchInfiniteQuery(options);
  await cache.client.fetchInfiniteQuery(
    cache.relationships({
      level: "note",
      endpointIds: ["a", "b", "a"],
      includeDismissed: false,
      limit: 30,
    }),
  );
  expect(reads).toBe(1);
  cache.client.setQueryData(workspaceKeys.note(note.id), note);
  await cache.api("/relationships/note/pair/review", { dismissed: true });
  expect(cache.client.getQueryState(options.queryKey)?.isInvalidated).toBe(
    true,
  );
  expect(
    cache.client.getQueryState(workspaceKeys.note(note.id))?.isInvalidated,
  ).toBe(false);
});

test("deleting a source removes cached connection evidence and fences a held old page", async () => {
  const connection = {
    level: "note",
    from: { id: note.id },
    to: { id: "other" },
  };
  const page = { items: [connection], nextCursor: null, status: "ready" };
  const held = Promise.withResolvers<typeof page>();
  let hold = false;
  let signal: AbortSignal | undefined;
  const cache = cacheWith(async (path, _body, _method, abort) => {
    if (path === "/memories/delete")
      return { results: [{ id: note.id, outcome: "deleted" }] };
    if (hold) {
      signal = abort;
      return held.promise;
    }
    return page;
  });
  const options = cache.relationships({ level: "note", endpointId: note.id });
  await cache.client.fetchInfiniteQuery(options);
  hold = true;
  await cache.client.invalidateQueries({
    queryKey: options.queryKey,
    refetchType: "none",
  });
  const pending = cache.client
    .fetchInfiniteQuery(options)
    .catch(() => undefined);
  await cache.api("/memories/delete", {
    items: [{ id: note.id, expectedVersion: 1 }],
  });
  expect(signal?.aborted).toBe(true);
  held.resolve(page);
  await pending;
  expect(cache.client.getQueryData(options.queryKey)?.pages[0].items).toEqual(
    [],
  );
});

test("source revision evidence is removed on deletion and a held historical read cannot restore it", async () => {
  const path = `/memories/${note.id}/revisions/1`;
  const held = Promise.withResolvers<unknown>();
  let hold = false;
  let signal: AbortSignal | undefined;
  const cache = cacheWith(async (url, _body, _method, abort) => {
    if (url === "/memories/delete")
      return { results: [{ id: note.id, outcome: "deleted" }] };
    if (hold) {
      signal = abort;
      return held.promise;
    }
    return { id: note.id, version: 1, content: "Original source" };
  });
  const options = cache.resource(path);
  await cache.client.fetchQuery(options);
  hold = true;
  await cache.client.invalidateQueries({
    queryKey: options.queryKey,
    refetchType: "none",
  });
  const pending = cache.client.fetchQuery(options).catch(() => undefined);
  await cache.api("/memories/delete", {
    items: [{ id: note.id, expectedVersion: 1 }],
  });
  expect(signal?.aborted).toBe(true);
  held.resolve({ id: note.id, version: 1, content: "Original source" });
  await pending;
  expect(cache.client.getQueryData(options.queryKey)).toBeUndefined();
});

test("account teardown rejects a late successful save and clears every snapshot", async () => {
  const response = Promise.withResolvers<Memory>();
  const old = cacheWith(async () => response.promise);
  const save = old
    .api("/memories", { content: "Private account A" })
    .catch((error) => error.name);
  old.dispose();
  const next = cacheWith(async () => ({ ...note, content: "Account B" }));
  response.resolve(note);
  expect(await save).toBe("AbortError");
  expect(old.client.getQueryCache().getAll()).toHaveLength(0);
  expect((await next.client.fetchQuery(next.note(note.id)))?.content).toBe(
    "Account B",
  );
});

test("source edits immediately hide assistance evidence and fence a held preview read", async () => {
  const held = Promise.withResolvers<unknown>();
  let hold = false;
  const preview = {
    id: "preview",
    status: "ready",
    result: {
      items: [{ text: "Old task", sources: [{ id: note.id, version: 1 }] }],
    },
  };
  const cache = cacheWith(async (path) =>
    path === "/memories"
      ? { ...note, version: 2 }
      : hold
        ? held.promise
        : preview,
  );
  const options = cache.resource<typeof preview>("/assistance/preview");
  await cache.client.fetchQuery(options);
  hold = true;
  await cache.client.invalidateQueries({
    queryKey: options.queryKey,
    refetchType: "none",
  });
  const pending = cache.client.fetchQuery(options).catch(() => undefined);
  await cache.api("/memories", {
    id: note.id,
    expectedVersion: 1,
    content: "Changed",
  });
  expect(cache.client.getQueryData(options.queryKey)?.result).toBeNull();
  held.resolve(preview);
  await pending;
  expect(cache.client.getQueryData(options.queryKey)?.result).toBeNull();
});

test("teardown also releases imperative readers and inactive snapshots have a bounded cap", async () => {
  const cache = cacheWith(async () => new Promise(() => {}));
  const read = cache.fetch("/projects").catch((error) => error.name);
  cache.dispose();
  expect(await read).toBe("AbortError");
  cache.start("cache-bounds-test");
  for (let index = 0; index < 240; index++)
    cache.client.setQueryData(
      workspaceKeys.resource("/ask", { query: `search ${index}` }),
      { sources: [] },
    );
  expect(cache.client.getQueryCache().getAll()).toHaveLength(200);
});

test("committed edits fence held reads and only refresh old/new notebook dependencies", async () => {
  const unrelated = "00000000-0000-4000-a000-000000000002";
  const destination = "00000000-0000-4000-a000-000000000003";
  let current = note;
  const calls: (string | null | undefined)[] = [];
  const cache = cacheWith(async (path, body) => {
    if (path === "/memories") {
      current = {
        ...note,
        version: 2,
        projectId: destination,
        content: "Moved",
      };
      return current;
    }
    const filters = body as Partial<MemoryList>;
    calls.push(filters.projectId);
    return {
      items:
        filters.projectId === undefined ||
        filters.projectId === current.projectId
          ? [current]
          : [],
      nextCursor: null,
    };
  });
  const unsubscribe = [undefined, null, destination, unrelated].map(
    (projectId) => {
      const observer = new InfiniteQueryObserver(
        cache.client,
        cache.notes({ projectId }),
      );
      return observer.subscribe(() => {});
    },
  );
  await expect.poll(() => calls.length).toBe(4);
  await expect
    .poll(() => cache.client.getQueryData(workspaceKeys.note(note.id)))
    .toEqual(note);
  calls.length = 0;
  await cache.api("/memories", {
    id: note.id,
    expectedVersion: 1,
    projectId: destination,
  });
  await expect.poll(() => calls.length).toBe(3);
  expect(calls).not.toContain(unrelated);
  expect(
    cache.client.getQueryData<Memory>(workspaceKeys.note(note.id))?.version,
  ).toBe(2);
  unsubscribe.forEach((stop) => stop());
});

test("deleted notes cannot return through a held list response or a later stale detail", async () => {
  const held = Promise.withResolvers<{ items: Memory[]; nextCursor: null }>();
  let hold = false;
  const cache = cacheWith(async (path) =>
    path === "/memories/delete"
      ? { results: [{ id: note.id, outcome: "deleted" }] }
      : path === "/memories/search"
        ? hold
          ? held.promise
          : { items: [note], nextCursor: null }
        : note,
  );
  const options = cache.notes();
  await cache.client.fetchInfiniteQuery(options);
  hold = true;
  const read = cache.client
    .fetchInfiniteQuery({ ...options, staleTime: 0 })
    .catch(() => null);
  await cache.api("/memories/delete", {
    items: [{ id: note.id, expectedVersion: 1 }],
  });
  held.resolve({ items: [note], nextCursor: null });
  await read;
  expect(cache.client.getQueryData(options.queryKey)?.pages[0].items).toEqual(
    [],
  );
  expect(
    await cache.client.fetchQuery({ ...cache.note(note.id), staleTime: 0 }),
  ).toBeNull();
});

test("content versions never roll back, while equal-version worker enrichment can refresh", async () => {
  let current = { ...note, version: 3 };
  const cache = cacheWith(async () => current);
  const erased: unknown[] = [];
  cache.observePrivacy((change) => erased.push(change));
  await cache.client.fetchQuery(cache.note(note.id));
  current = { ...note, version: 2, status: "archived" };
  await cache.api("/memories", { id: note.id });
  expect(
    cache.client.getQueryData<Memory>(workspaceKeys.note(note.id))?.version,
  ).toBe(3);
  expect(erased).toEqual([]);
  current = { ...note, version: 3, indexing: "failed" };
  await cache.client.fetchQuery({ ...cache.note(note.id), staleTime: 0 });
  expect(
    cache.client.getQueryData<Memory>(workspaceKeys.note(note.id))?.indexing,
  ).toBe("failed");
});

test("a delayed notebook mutation cannot roll back a newer cached notebook version", async () => {
  const project = {
    id: "00000000-0000-4000-a000-000000000010",
    name: "New name",
    identity: "test:cache",
    parentId: null,
    version: 3,
  };
  const cache = cacheWith(async (_path, _body, method) =>
    method === "PATCH"
      ? { ...project, name: "Old name", version: 2 }
      : [project],
  );
  await cache.client.fetchQuery(cache.resource("/projects"));
  await cache.api(
    `/projects/${project.id}`,
    { name: "Old name", expectedVersion: 1 },
    "PATCH",
  );
  expect(
    cache.client.getQueryData(workspaceKeys.resource("/projects")),
  ).toEqual([project]);
});

test("a notebook creation cannot masquerade as the complete directory or renew unrelated entries", async () => {
  const project = {
    id: "00000000-0000-4000-a000-000000000010",
    name: "Created",
    version: 1,
  };
  const cache = cacheWith(async () => project);
  const key = workspaceKeys.resource("/projects");
  await cache.api("/projects", { name: project.name });
  expect(cache.client.getQueryData(key)).toBeUndefined();
  cache.client.setQueryData(key, [], { updatedAt: 1000 });
  await cache.api("/projects", { name: project.name });
  expect(cache.client.getQueryData(key)).toEqual([project]);
  expect(cache.client.getQueryState(key)?.dataUpdatedAt).toBe(1000);
});

test("authentication loss clears cached content and not-found details remove list copies", async () => {
  let status = 200,
    denied = 0;
  const cache = cacheWith(
    async (path) => {
      if (status !== 200)
        throw new DashboardApiError("denied", "Unavailable", status);
      return path === "/memories/search"
        ? { items: [note], nextCursor: null }
        : note;
    },
    () => {
      denied++;
    },
  );
  const list = cache.notes();
  await cache.client.fetchInfiniteQuery(list);
  status = 404;
  await expect(
    cache.client.fetchQuery({ ...cache.note(note.id), staleTime: 0 }),
  ).rejects.toThrow("Unavailable");
  expect(cache.client.getQueryData(list.queryKey)?.pages[0].items).toEqual([]);
  status = 401;
  await expect(
    cache.client.fetchQuery(cache.resource("/me")),
  ).rejects.toBeDefined();
  expect(denied).toBe(1);
  expect(cache.client.getQueryCache().getAll()).toHaveLength(0);
});

test("expiry removes active-list membership at the deadline and purge hides the detail", async () => {
  const now = Date.now();
  const expiring = {
    ...note,
    expiresAt: new Date(now + 150).toISOString(),
    purgeAt: new Date(now + 350).toISOString(),
  };
  const cache = cacheWith(async () => ({
    items: [expiring],
    nextCursor: null,
  }));
  const erased: unknown[] = [];
  cache.observePrivacy((change) => erased.push(change));
  const list = cache.notes();
  await cache.client.fetchInfiniteQuery(list);
  expect(cache.client.getQueryData(list.queryKey)?.pages[0].items).toHaveLength(
    1,
  );
  await expect
    .poll(() => cache.client.getQueryData(list.queryKey)?.pages[0].items)
    .toEqual([]);
  expect(erased).toContainEqual({ ids: [note.id] });
  await expect
    .poll(() => cache.client.getQueryData(workspaceKeys.note(note.id)))
    .toBeNull();
});

test("transient read failures retain useful snapshots, bounded retries exclude denied responses", async () => {
  let fail = false,
    calls = 0;
  const cache = cacheWith(async () => {
    calls++;
    if (fail) throw new DashboardApiError("offline", "Offline", 503);
    return note;
  });
  await cache.client.fetchQuery(cache.note(note.id));
  fail = true;
  await expect(
    cache.client.fetchQuery({
      ...cache.note(note.id),
      staleTime: 0,
      retryDelay: 0,
    }),
  ).rejects.toThrow("Offline");
  expect(calls).toBe(3);
  expect(cache.client.getQueryData(workspaceKeys.note(note.id))).toEqual(note);
  expect(operationForRequest("/memories/search", "POST")).toBe("memory_recall");
  expect(operationForRequest("/memories", "POST")).toBe("memory_write");
});

test("reprocessing an old note polls from observation time and stops at its bound", async () => {
  const cache = cacheWith(async () => ({ ...note, indexing: "pending" }));
  const options = cache.note(note.id);
  await cache.client.fetchQuery(options);
  const query = cache.client
    .getQueryCache()
    .find({ queryKey: options.queryKey })!;
  const interval = options.refetchInterval as (
    query: unknown,
  ) => number | false;
  const original = Date.now;
  let now = original();
  Date.now = () => now;
  try {
    expect(interval(query)).toBe(5000);
    now += 120001;
    expect(interval(query)).toBe(false);
    cache.client.setQueryData(options.queryKey, note);
    expect(interval(query)).toBe(false);
    const pendingNote: Memory = {
      ...note,
      indexing: "pending",
    };
    cache.client.setQueryData(options.queryKey, pendingNote);
    expect(interval(query)).toBe(5000);
  } finally {
    Date.now = original;
  }
});

test("expiry still prunes a list after its inactive detail snapshot is evicted", async () => {
  const expiring = {
    ...note,
    expiresAt: new Date(Date.now() + 150).toISOString(),
  };
  const cache = cacheWith(async (path) =>
    path === "/memories/search"
      ? { items: [expiring], nextCursor: null }
      : { ...note, id: "00000000-0000-4000-a000-000000000099" },
  );
  const options = cache.notes();
  await cache.client.fetchInfiniteQuery(options);
  cache.client.removeQueries({ queryKey: workspaceKeys.note(note.id) });
  await cache.api("/memories", { content: "Another note reschedules expiry" });
  await expect
    .poll(() => cache.client.getQueryData(options.queryKey)?.pages[0].items)
    .toEqual([]);
});

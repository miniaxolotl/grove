import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { createDatabase, tenant } from "@lib/database";
import { MemoryService, Sharing, sessionPrincipal } from "@lib/memory";
import {
  GroveError,
  grantSchema,
  rememberSchema,
  type Principal,
} from "@lib/shared/contracts";
import {
  shareEnableSchema,
  shareScopeSchema,
  shareDurationSchema,
  type ShareState,
  type ShareTarget,
} from "@lib/shared/sharing";
import { createApp } from "../../packages/api/src/app.ts";
import { captureCommentSelection } from "@lib/shared/comment-passages";

const url = process.env.TEST_DATABASE_URL;
const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL;
assert(
  url && ownerUrl && new URL(ownerUrl).pathname.endsWith("_test"),
  "Use disposable test databases",
);
const db = createDatabase(url);
const admin = createDatabase(ownerUrl);
const service = new MemoryService(
  db,
  "sharing-test-cursor-secret-at-least-32-characters",
);
const sharing = new Sharing(service, {
  key: "ab".repeat(32),
  siteUrl: "https://grove.example.test",
});
const secret = (state: ShareState) =>
  new URL(state.direct!.url!).pathname.split("/").at(-1)!;
const enable = (
  target: ShareTarget,
  version = 1,
  includeDescendants = false,
  principal = alice,
) =>
  sharing.enable(
    principal,
    target,
    shareEnableSchema.parse({
      operationId: randomUUID(),
      expectedVersion: 0,
      expectedTargetVersion: version,
      includeDescendants,
    }),
  );
const notebook = (name: string, parentId?: string) =>
  service.project(alice, { name, identity: randomUUID(), parentId });
let alice: Principal;
let bob: Principal;
test("shared discussions follow a note only through live discussion-enabled links", async () => {
  const subject = `user_discussions_${randomUUID()}`;
  const { rows } = await db.raw("SELECT * FROM grove_account(?)", [subject]);
  const alice = sessionPrincipal(rows[0].id, subject);
  const book = await service.project(alice, {
    name: "Discussion notebook",
    identity: randomUUID(),
  });
  const source = "# Trip\n\nPack 🎒 twice; pack 🎒 again.";
  const note = await save(alice, source, book.id);
  const direct = await enable(
    { kind: "note", id: note.id },
    note.version,
    false,
    alice,
  );
  const covering = await enable(
    { kind: "notebook", id: book.id },
    book.version,
    false,
    alice,
  );
  const first = secret(direct),
    second = secret(covering);
  const read = { action: "read" };
  await assert.rejects(sharing.discussions(first, note.id, read), {
    code: "not_found",
  });
  const settings = (
    permission: "view" | "discuss" | "comment",
    expectedVersion: number,
  ) => ({ operationId: randomUUID(), permission, expectedVersion });
  await sharing.change(
    alice,
    direct.direct!.id,
    "scope",
    settings("comment", 1),
  );
  await sharing.change(
    alice,
    covering.direct!.id,
    "scope",
    settings("discuss", 1),
  );
  const from = source.lastIndexOf("🎒");
  const create = {
    action: "create",
    operationId: randomUUID(),
    displayName: "Hiker",
    body: "Which pack?",
    noteVersion: note.version,
    selection: await captureCommentSelection(source, { from, to: from + 2 }),
  };
  const app = createApp({
    memories: service,
    shareLinkKey: "ab".repeat(32),
    auth: {
      async principal() {
        return bob;
      },
    },
    siteUrl: "https://grove.example.test",
    origin: "https://api.example.test",
    issuer: "https://clerk.example.test",
    webhookSecret: "unused",
    ready: async () => {},
  });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const input = { token: first, noteId: note.id };
  const signedPath = "/v1/shared-discussions";
  const anonymousPath = `/public/shares/${second}/notes/${note.id}/discussions`;
  const { data: identity } = await (
    await post(signedPath, { ...input, action: read })
  ).json();
  assert(identity.session);
  assert.equal(
    (await post(signedPath, { ...input, action: create })).status,
    401,
  );
  const created = await post(signedPath, {
    ...input,
    action: create,
    session: identity.session,
  });
  assert.equal(created.status, 200);
  const { data: added } = await created.json();
  assert.equal(added.messages[0].mine, true);
  assert.equal(added.threads[0].excerpt, "🎒");
  assert.deepEqual(added.threads[0].range, { from, to: from + 2 });
  const publicResponse = await post(anonymousPath, read);
  assert.equal(publicResponse.status, 200);
  const { data: publicView } = await publicResponse.json();
  assert(!publicView.session);
  assert.equal(publicView.messages[0].mine, false);
  assert(!JSON.stringify(publicView).includes(bob.accountId));
  assert.equal(publicView.messages[0].body, "Which pack?");
  assert.equal(
    (await sharing.discussions(first, note.id, create, bob)).threads.length,
    1,
  );
  await assert.rejects(sharing.discussions(second, note.id, create, bob), {
    code: "forbidden",
  });
  await assert.rejects(sharing.discussions(first, note.id, create), {
    code: "forbidden",
  });
  assert.deepEqual((await service.comments(alice, note.id)).threads, []);
  await service.changeComment(alice, note.id, {
    action: "create",
    operationId: randomUUID(),
    noteVersion: 1,
    selection: create.selection!,
    body: "Private itinerary",
  });
  assert(
    !JSON.stringify(await sharing.discussions(second, note.id, read)).includes(
      "Private itinerary",
    ),
  );
  const threadId = added.threadId!;
  const reply = {
    action: "reply",
    threadId,
    version: 1,
    operationId: randomUUID(),
    body: "The green one.",
    displayName: "Guide",
  };
  const replies = await sharing.discussions(first, note.id, reply, alice);
  assert.equal(replies.messages.length, 2);
  assert.equal(
    (await sharing.discussions(first, note.id, reply, alice)).messages.length,
    2,
  );
  const remove = {
    action: "remove",
    threadId,
    version: 2,
    messageId: reply.operationId,
    operationId: randomUUID(),
  };
  await assert.rejects(sharing.discussions(first, note.id, remove, bob), {
    code: "forbidden",
  });
  assert.equal(
    (await sharing.discussions(first, note.id, remove, alice)).messages[1].body,
    null,
  );
  const edit = {
    action: "edit",
    threadId,
    version: 3,
    messageId: create.operationId,
    body: "Which green pack?",
    operationId: randomUUID(),
  };
  assert.equal(
    (await sharing.discussions(first, note.id, edit, bob)).messages[0].body,
    edit.body,
  );
  const resolve = {
    action: "resolve",
    threadId,
    version: 4,
    resolved: true,
    operationId: randomUUID(),
  };
  await assert.rejects(sharing.discussions(first, note.id, resolve, bob), {
    code: "forbidden",
  });
  assert.equal(
    (await sharing.discussions(first, note.id, resolve, alice)).threads[0]
      .resolved,
    true,
  );
  await sharing.change(alice, direct.direct!.id, "revoke", {
    expectedVersion: 2,
    operationId: randomUUID(),
  });
  await assert.rejects(sharing.discussions(first, note.id, read), {
    code: "not_found",
  });
  assert.equal(
    (await sharing.discussions(second, note.id, read)).threads.length,
    1,
  );
  const deleted = await sharing.discussions(
    second,
    note.id,
    { action: "delete", threadId, version: 5, operationId: randomUUID() },
    alice,
  );
  assert.equal(deleted.threads.length, 0);
  await assert.rejects(
    sharing.discussions(
      second,
      note.id,
      { ...read, threadId },
      { ...bob, type: "key" },
    ),
    { status: 403 },
  );
  const outside = await save(alice, "Outside this notebook");
  await assert.rejects(sharing.discussions(second, outside.id, read), {
    code: "not_found",
  });
});
test("public navigation resolves cold nested notes, sibling boundaries and scoped title search", async () => {
  const root = await notebook("Reader root");
  const child = await notebook("Reader child", root.id);
  const outside = await notebook("Reader outside");
  const notes = await Promise.all([
    save(alice, "# Shared needle one", child.id),
    save(alice, "# Shared needle two", child.id),
    save(alice, "# Shared needle secret", outside.id),
  ]);
  const [first, second] = notes
    .slice(0, 2)
    .sort((a, b) => a.id.localeCompare(b.id));
  const link = await enable(
    { kind: "notebook", id: root.id },
    root.version,
    true,
  );
  const token = secret(link);
  const nav = await sharing.navigation(token, { noteId: first.id });
  assert.equal(nav.folder?.id, child.id);
  assert.equal(nav.folder?.parentId, root.id);
  assert.equal(nav.previous, null);
  assert.equal(nav.next?.id, second.id);
  const reader = await sharing.reader(token, { kind: "notes", id: first.id });
  assert.equal(reader.data.note?.id, first.id);
  assert.equal(reader.listing?.notebook?.id, child.id);
  assert.equal(reader.navigation?.next?.id, second.id);
  const results = await sharing.navigation(token, { q: "needle" });
  assert.deepEqual(
    results.results.map((n) => n.id).sort(),
    [first.id, second.id].sort(),
  );
  assert(!JSON.stringify(results).includes("secret"));
  await assert.rejects(sharing.navigation(token, { noteId: notes[2].id }), {
    code: "not_found",
  });
  const direct = await enable({ kind: "note", id: first.id }, first.version);
  await assert.rejects(sharing.navigation(secret(direct), { q: "needle" }), {
    code: "not_found",
  });
  await sharing.change(alice, link.direct!.id, "revoke", {
    operationId: randomUUID(),
    expectedVersion: 1,
  });
  await assert.rejects(sharing.navigation(token, { noteId: first.id }), {
    code: "not_found",
  });
});
before(async () => {
  const account = async () => {
    const subject = `user_sharing_${randomUUID()}`;
    const { rows } = await db.raw("SELECT * FROM grove_account(?)", [subject]);
    return sessionPrincipal(rows[0].id, subject);
  };
  alice = await account();
  bob = await account();
});

test("public title search pages are bounded and cursors cannot cross query or scope changes", async () => {
  const subject = `user_reader_paging_${randomUUID()}`;
  const { rows } = await db.raw("SELECT * FROM grove_account(?)", [subject]);
  const owner = sessionPrincipal(rows[0].id, subject);
  const root = await service.project(owner, {
    name: "Paged reader",
    identity: randomUUID(),
  });
  const child = await service.project(owner, {
    name: "Hidden child",
    identity: randomUUID(),
    parentId: root.id,
  });
  await Promise.all(
    Array.from({ length: 32 }, (_, index) =>
      save(owner, `# Page needle ${index}`, root.id),
    ),
  );
  const hidden = await save(owner, "# Page needle outside scope", child.id);
  const link = await sharing.enable(
    owner,
    { kind: "notebook", id: root.id },
    shareEnableSchema.parse({
      operationId: randomUUID(),
      expectedVersion: 0,
      expectedTargetVersion: root.version,
      includeDescendants: false,
    }),
  );
  const token = secret(link);
  const first = await sharing.navigation(token, { q: "Page needle" });
  assert.equal(first.results.length, 30);
  assert(first.nextCursor);
  assert(!first.results.some((note) => note.id === hidden.id));
  const second = await sharing.navigation(token, {
    q: "Page needle",
    cursor: first.nextCursor,
  });
  assert.equal(second.results.length, 2);
  assert.equal(
    new Set([...first.results, ...second.results].map((note) => note.id)).size,
    32,
  );
  await assert.rejects(
    sharing.navigation(token, { q: "different", cursor: first.nextCursor }),
    { code: "invalid_cursor" },
  );
  await sharing.change(owner, link.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 1,
    includeDescendants: true,
  });
  await assert.rejects(
    sharing.navigation(token, { q: "Page needle", cursor: first.nextCursor }),
    { code: "invalid_cursor" },
  );
});

test("owner-only management keeps tokens encrypted, stable and retry-safe", async () => {
  const note = await save(alice);
  const target = { kind: "note", id: note.id } as const;
  const input = shareEnableSchema.parse({
    operationId: randomUUID(),
    expectedVersion: 0,
    expectedTargetVersion: note.version,
  });
  const [first, retry, concurrent] = await Promise.all([
    sharing.enable(alice, target, input),
    sharing.enable(alice, target, input),
    sharing.enable(alice, target, { ...input, operationId: randomUUID() }),
  ]);
  assert.deepEqual(first, retry);
  assert.deepEqual(first, concurrent);
  assert.deepEqual(await sharing.get(alice, target), first);
  const stored = await admin("public_shares")
    .where({ id: first.direct!.id })
    .first();
  assert(!JSON.stringify(stored).includes(secret(first)));
  assert(
    !JSON.stringify(
      await admin("public_share_operations").where({ shareId: stored.id }),
    ).includes(secret(first)),
  );
  await assert.rejects(sharing.get(bob, target), { code: "not_found" });
  await assert.rejects(sharing.enable(bob, target, input), {
    code: "not_found",
  });
  await assert.rejects(
    sharing.change(bob, stored.id, "revoke", {
      operationId: randomUUID(),
      expectedVersion: 1,
    }),
    { code: "not_found" },
  );
  const grant = await service.grant(
    alice,
    {
      name: "Broad agent",
      capabilities: ["memory:read", "memory:write", "memory:delete"],
      personal: true,
      allProjects: true,
      projectIds: [],
    },
    { key: true },
  );
  for (const type of ["key", "oauth"] as const) {
    const agent: Principal = {
      ...alice,
      type,
      connectionId: grant.connection.id,
      clientId: grant.connection.clientId ?? "agent",
      issuedAt: Date.now(),
    };
    await assert.rejects(sharing.enable(agent, target, input));
  }
  await assert.rejects(
    sharing.enable(alice, target, { ...input, expectedTargetVersion: 99 }),
    { code: "operation_conflict" },
  );
  const replacement = await sharing.change(alice, stored.id, "rotate", {
    operationId: randomUUID(),
    expectedVersion: 1,
  });
  assert.notEqual(secret(first), secret(replacement));
  await assert.rejects(sharing.read(secret(first)), { code: "not_found" });
  await assert.rejects(sharing.enable(alice, target, input), {
    code: "version_conflict",
  });
  const revoke = { operationId: randomUUID(), expectedVersion: 2 };
  const off = await sharing.change(alice, stored.id, "revoke", revoke);
  assert.equal(off.direct!.url, null);
  assert.equal(off.direct!.active, false);
  assert.deepEqual(
    await sharing.change(alice, stored.id, "revoke", revoke),
    off,
  );
  await assert.rejects(sharing.read(secret(replacement)), {
    code: "not_found",
  });
  const on = await sharing.enable(alice, target, {
    ...input,
    operationId: randomUUID(),
    expectedVersion: 3,
  });
  assert.notEqual(secret(on), secret(first));
  assert.equal((await sharing.read(secret(on))).note!.content, note.content);
});

test("native note sharing requires an explicit current grant and never exposes other notebook links", async () => {
  const project = await notebook("Private source notebook");
  const other = await notebook("Outside browser access");
  const note = await save(
    alice,
    "# A note to share\n\nOnly this note.",
    project.id,
  );
  const target = { kind: "note", id: note.id } as const;
  await enable({ kind: "notebook", id: project.id });
  const grant = grantSchema.parse({
    name: "Browser",
    capabilities: ["memory:read"],
    personal: false,
    projectIds: [project.id],
    sharingEnabled: false,
  });
  const { connection } = await service.grant(alice, grant, {
    clientId: `browser-${randomUUID()}`,
  });
  const browser: Principal = {
    ...alice,
    type: "oauth",
    connectionId: connection.id,
    clientId: connection.clientId!,
    issuedAt: Date.now(),
  };
  const input = shareEnableSchema.parse({
    operationId: randomUUID(),
    expectedVersion: 0,
    expectedTargetVersion: note.version,
    duration: "1d",
  });
  await assert.rejects(sharing.get(browser, target), { code: "forbidden" });
  await assert.rejects(sharing.enable(browser, target, input), {
    code: "forbidden",
  });
  await service.grant(
    alice,
    { ...grant, sharingEnabled: true },
    { id: connection.id },
  );
  assert.deepEqual(
    (await sharing.get(browser, target)).inherited,
    [],
    "native note scope never discloses covering notebook IDs/names",
  );
  const shared = await sharing.enable(browser, target, input);
  const app = createApp({
    memories: service,
    shareLinkKey: "ab".repeat(32),
    auth: { principal: async () => browser },
    origin: "https://api.example.test",
    siteUrl: "https://grove.example.test",
    issuer: "https://clerk.example.test",
    webhookSecret: "unused",
    ready: async () => {},
  });
  const headers = {
    authorization: "Bearer scoped-browser-fixture",
    origin: `chrome-extension://${"a".repeat(32)}`,
    "content-type": "application/json",
  };
  const response = await app.request(`/v1/memories/${note.id}/share`, {
    headers,
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.inherited, []);
  assert.equal(
    (
      await app.request(`/v1/memories/${note.id}/share`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      })
    ).status,
    200,
    "existing native-origin HTTP routes preserve explicit scoped publication",
  );
  assert.equal(
    (await app.request(`/v1/projects/${project.id}/share`, { headers })).status,
    403,
  );
  assert.equal((await sharing.read(secret(shared))).note!.id, note.id);
  assert.deepEqual(await sharing.enable(browser, target, input), shared);
  await assert.rejects(
    sharing.get(browser, { kind: "notebook", id: project.id }),
    { code: "forbidden" },
  );
  await assert.rejects(sharing.get({ ...browser, type: "key" }, target), {
    code: "forbidden",
  });
  const outside = await save(alice, "Outside note", other.id);
  await assert.rejects(sharing.get(browser, { kind: "note", id: outside.id }), {
    code: "forbidden",
  });
  const revoked = await sharing.change(browser, shared.direct!.id, "revoke", {
    operationId: randomUUID(),
    expectedVersion: shared.direct!.version,
  });
  assert.equal(revoked.direct!.active, false);
  const renewed = await sharing.enable(browser, target, {
    ...input,
    operationId: randomUUID(),
    expectedVersion: revoked.direct!.version,
  });
  await service.grant(
    alice,
    { ...grant, sharingEnabled: false },
    { id: connection.id },
  );
  await assert.rejects(sharing.get(browser, target), { code: "forbidden" });
  await assert.rejects(sharing.enable(browser, target, input), {
    code: "forbidden",
  });
  await assert.rejects(
    sharing.change(browser, renewed.direct!.id, "revoke", {
      operationId: randomUUID(),
      expectedVersion: renewed.direct!.version,
    }),
    { code: "forbidden" },
  );
  await service.grant(
    alice,
    { ...grant, sharingEnabled: true, projectIds: [other.id] },
    { id: connection.id },
  );
  await assert.rejects(
    sharing.change(browser, renewed.direct!.id, "revoke", {
      operationId: randomUUID(),
      expectedVersion: renewed.direct!.version,
    }),
    { code: "forbidden" },
  );
  assert.equal(
    (await sharing.read(secret(renewed))).note!.id,
    note.id,
    "removing connection permission does not falsely claim public-link revocation",
  );
});

test("timed links use server deadlines for all six durations and retries never extend them", async () => {
  for (const [duration, seconds] of [
    ["1h", 3600],
    ["4h", 14400],
    ["1d", 86400],
    ["1w", 604800],
    ["2w", 1209600],
    ["1mo", 2592000],
  ] as const) {
    const note = await save(alice);
    const target = { kind: "note", id: note.id } as const;
    const input = shareEnableSchema.parse({
      operationId: randomUUID(),
      expectedVersion: 0,
      expectedTargetVersion: 1,
      duration,
    });
    const before = Date.now();
    const state = await sharing.enable(alice, target, input);
    const deadline = Date.parse(state.direct!.expiresAt!);
    assert(deadline >= before + seconds * 1000);
    assert(deadline <= Date.now() + seconds * 1000);
    assert.equal(state.direct!.duration, duration);
    assert.equal((await sharing.read(secret(state))).note!.id, note.id);
    assert.deepEqual(await sharing.enable(alice, target, input), state);
    // A concurrent first enable with a different duration must not silently agree.
    await assert.rejects(
      sharing.enable(alice, target, {
        ...input,
        operationId: randomUUID(),
        duration: null,
      }),
      { code: "version_conflict" },
    );
    const rotate = { operationId: randomUUID(), expectedVersion: 1 };
    const rotated = await sharing.change(
      alice,
      state.direct!.id,
      "rotate",
      rotate,
    );
    assert.equal(rotated.direct!.expiresAt, state.direct!.expiresAt);
    assert.deepEqual(
      await sharing.change(alice, state.direct!.id, "rotate", rotate),
      rotated,
    );
    await assert.rejects(sharing.read(secret(state)), { code: "not_found" });
  }
  for (const invalid of [0, -1, 3600, "2h", "forever", "", {}])
    assert.equal(shareDurationSchema.safeParse(invalid).success, false);
  assert.equal(
    shareScopeSchema.safeParse({
      operationId: randomUUID(),
      expectedVersion: 1,
    }).success,
    false,
  );
  assert.equal(
    shareEnableSchema.safeParse({
      operationId: randomUUID(),
      expectedVersion: 0,
      expectedTargetVersion: 1,
      expiresAt: "2099-01-01T00:00:00Z",
    }).success,
    false,
  );
});

test("expiry edits preserve the URL, fence stale writes and keep scope-only saves from extending access", async () => {
  const root = await notebook("Timed settings");
  await save(alice, "# One", root.id);
  await save(alice, "# Two", root.id);
  const state = await enable({ kind: "notebook", id: root.id });
  assert.equal(state.direct!.duration, null);
  assert.equal(state.direct!.expiresAt, null);
  const input = {
    operationId: randomUUID(),
    expectedVersion: 1,
    duration: "1h" as const,
  };
  await assert.rejects(sharing.change(bob, state.direct!.id, "scope", input), {
    code: "not_found",
  });
  const timed = await sharing.change(alice, state.direct!.id, "scope", input);
  assert.equal(timed.direct!.url, state.direct!.url);
  assert.deepEqual(
    await sharing.change(alice, state.direct!.id, "scope", input),
    timed,
  );
  await assert.rejects(
    sharing.change(alice, state.direct!.id, "scope", {
      ...input,
      operationId: randomUUID(),
      duration: "1w",
    }),
    { code: "version_conflict" },
  );
  const page = await sharing.read(secret(timed), "root", undefined, {
    limit: 1,
  });
  const scope = await sharing.change(alice, state.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 2,
    includeDescendants: true,
    duration: "1h",
  });
  assert.equal(scope.direct!.expiresAt, timed.direct!.expiresAt);
  await assert.rejects(
    sharing.read(secret(timed), "root", undefined, {
      limit: 1,
      cursor: page.nextCursor!,
    }),
    { code: "invalid_cursor" },
  );
  const unlimited = await sharing.change(alice, state.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 3,
    duration: null,
  });
  assert.equal(unlimited.direct!.expiresAt, null);
  assert.equal(unlimited.direct!.url, state.direct!.url);
});

test("expired note and notebook links deny every public route and inherited access; renewal creates a new secret", async () => {
  const root = await notebook("Timed root");
  const child = await notebook("Timed child", root.id);
  const note = await save(alice, "# Nested", child.id);
  await save(alice, "# First", root.id);
  await save(alice, "# Second", root.id);
  const target = { kind: "notebook", id: root.id } as const;
  const input = shareEnableSchema.parse({
    operationId: randomUUID(),
    expectedVersion: 0,
    expectedTargetVersion: 1,
    includeDescendants: true,
    duration: "1h",
  });
  const state = await sharing.enable(alice, target, input);
  const direct = await sharing.enable(
    alice,
    { kind: "note", id: note.id },
    { ...input, operationId: randomUUID(), includeDescendants: false },
  );
  const page = await sharing.read(secret(state), "root", undefined, {
    limit: 1,
  });
  assert.equal(
    (await sharing.get(alice, { kind: "note", id: note.id })).inherited.length,
    1,
  );
  await admin("public_shares")
    .whereIn("id", [state.direct!.id, direct.direct!.id])
    .update({
      expiresAt: admin.raw("clock_timestamp() - interval '1 second'"),
    });
  for (const [kind, id] of [
    ["root", undefined],
    ["note", note.id],
    ["notebook", child.id],
  ] as const)
    await assert.rejects(sharing.read(secret(state), kind, id), {
      code: "not_found",
    });
  await assert.rejects(
    sharing.read(secret(state), "root", undefined, {
      limit: 1,
      cursor: page.nextCursor!,
    }),
    { code: "not_found" },
  );
  await assert.rejects(sharing.read(secret(direct)), { code: "not_found" });
  const current = await sharing.get(alice, { kind: "note", id: note.id });
  assert.equal(current.direct!.active, false);
  assert.equal(current.direct!.url, null);
  assert.equal(current.inherited.length, 0);
  for (const action of ["rotate", "scope"] as const)
    await assert.rejects(
      sharing.change(alice, state.direct!.id, action, {
        operationId: randomUUID(),
        expectedVersion: 1,
        duration: null,
      }),
      { code: "version_conflict" },
    );
  // Retry a completed create after expiration: it must not renew the deadline.
  assert.equal(
    (await sharing.enable(alice, target, input)).direct!.active,
    false,
  );
  const renewed = await sharing.enable(alice, target, {
    ...input,
    operationId: randomUUID(),
    expectedVersion: 1,
  });
  assert.notEqual(secret(renewed), secret(state));
  await assert.rejects(sharing.read(secret(state)), { code: "not_found" });
  assert.equal(
    (await sharing.read(secret(renewed), "note", note.id)).note!.id,
    note.id,
  );
  await sharing.change(alice, direct.direct!.id, "revoke", {
    operationId: randomUUID(),
    expectedVersion: 1,
  });
});

test("public SQL checks wall-clock expiry even inside a transaction started before the deadline", async () => {
  const note = await save(alice);
  const state = await enable({ kind: "note", id: note.id });
  await db.transaction(async (trx) => {
    // Fix transaction-start now() before installing a deadline in the past.
    await trx.raw("SELECT now()");
    await admin("public_shares")
      .where({ id: state.direct!.id })
      .update({ duration: "1h", expiresAt: admin.raw("clock_timestamp()") });
    const { rows } = await trx.raw(
      "SELECT grove_public_share(?, 'root', NULL, NULL, NULL, NULL, 30) AS value",
      [createHash("sha256").update(secret(state)).digest("hex")],
    );
    assert.equal(rows[0].value, null);
  });
});

test("public HTTP reads bypass identity services but never authorize private APIs or writes", async () => {
  const note = await save(alice, "# Public HTTP\nRead me.");
  const state = await enable({ kind: "note", id: note.id });
  let identityCalls = 0;
  const app = createApp({
    memories: service,
    shareLinkKey: "ab".repeat(32),
    auth: {
      async principal(request) {
        identityCalls++;
        if (request.headers.get("authorization") === "Bearer owner")
          return alice;
        throw new GroveError("unauthorized", "Sign in", 401);
      },
    },
    origin: "https://api.example.test",
    siteUrl: "https://grove.example.test",
    issuer: "https://clerk.example.test",
    webhookSecret: "unused",
    ready: async () => {},
  });
  const path = `/public/shares/${secret(state)}`;
  const response = await app.request(path);
  assert.equal(response.status, 200);
  assert.equal(identityCalls, 0);
  const body = await response.json();
  assert.equal(body.data.note.content, note.content);
  assert.deepEqual(Object.keys(body.data.note).sort(), [
    "content",
    "id",
    "linkedNoteIds",
    "title",
    "updatedAt",
  ]);
  for (const name of [
    "source",
    "enrichment",
    "accountId",
    "tokenDigest",
    "version",
    "identity",
  ])
    assert(!Object.hasOwn(body.data, name));
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("x-robots-tag")!, /noindex/);
  const reader = await app.request(`${path}/reader`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "root" }),
  });
  assert.equal(reader.status, 200);
  const projection = (await reader.json()).data;
  assert.equal(projection.data.note.content, note.content);
  assert.equal(projection.navigation, null);
  assert.equal(projection.listing, null);
  assert.equal(
    (
      await app.request(`${path}/navigation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: "Public" }),
      })
    ).status,
    404,
  );
  assert.equal(identityCalls, 0);
  assert.equal(
    (await app.request(path, { method: "PATCH", body: "{}" })).status,
    404,
  );
  assert.equal((await app.request("/public/shares/invalid")).status, 404);
  assert.equal(
    (
      await app.request(`/v1/memories/${note.id}`, {
        headers: { Authorization: `Bearer ${secret(state)}` },
      })
    ).status,
    401,
  );
  assert.equal(
    (await app.request(`/v1/memories/${note.id}/share`)).status,
    401,
  );
  const managed = await app.request(`/v1/memories/${note.id}/share`, {
    headers: { Authorization: "Bearer owner" },
  });
  assert.equal(managed.status, 200);
  assert.equal((await managed.json()).data.direct.url, state.direct!.url);
});

test("notebook permissions follow current membership and expose inherited sharing truthfully", async () => {
  const parent = await notebook("Private ancestor");
  const root = await notebook("Shared root", parent.id);
  const child = await notebook("Child", root.id);
  const outside = await notebook("Private sibling", parent.id);
  const main = await save(alice, "# Main", root.id);
  const nested = await save(alice, "# Nested", child.id);
  const other = await save(alice, "# Other", outside.id);
  const state = await enable({ kind: "notebook", id: root.id });
  const token = secret(state);
  const page = await sharing.read(token);
  assert.deepEqual(
    page.notes.map((n) => n.id),
    [main.id],
  );
  assert.equal(page.notebooks.length, 0);
  assert(!JSON.stringify(page).includes(parent.id));
  await assert.rejects(sharing.read(token, "note", nested.id), {
    code: "not_found",
  });
  const broad = await sharing.change(alice, state.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 1,
    includeDescendants: true,
  });
  assert.equal(secret(broad), token);
  assert.deepEqual(
    (await sharing.read(token)).notebooks.map((n) => n.id),
    [child.id],
  );
  assert.equal(
    (await sharing.read(token, "note", nested.id)).note!.content,
    nested.content,
  );
  assert.equal(
    (await sharing.get(alice, { kind: "note", id: nested.id })).inherited[0]!
      .projectId,
    root.id,
  );
  assert.equal(
    (await sharing.get(alice, { kind: "notebook", id: child.id })).inherited[0]!
      .projectId,
    root.id,
  );
  for (const [kind, id] of [
    ["notebook", parent.id],
    ["notebook", outside.id],
    ["note", other.id],
  ] as const) {
    await assert.rejects(sharing.read(token, kind, id), { code: "not_found" });
  }
  const direct = await enable({ kind: "note", id: nested.id });
  const disabled = await sharing.change(alice, direct.direct!.id, "revoke", {
    operationId: randomUUID(),
    expectedVersion: 1,
  });
  assert.equal(disabled.inherited.length, 1);
  await service.project(
    alice,
    {
      name: child.name,
      identity: child.identity,
      parentId: outside.id,
      expectedVersion: child.version,
    },
    child.id,
  );
  await assert.rejects(sharing.read(token, "note", nested.id), {
    code: "not_found",
  });
  assert.equal(
    (await sharing.get(alice, { kind: "note", id: nested.id })).inherited
      .length,
    0,
  );
  const newChild = await notebook("New child", root.id);
  const fresh = await save(alice, "# Newly added", newChild.id);
  assert.equal(
    (await sharing.read(token, "note", fresh.id)).note!.title,
    "Newly added",
  );
});

test("public pagination binds token, route, size and permission version", async () => {
  const root = await notebook("Pages");
  const notes = await Promise.all([
    save(alice, "# One", root.id),
    save(alice, "# Two", root.id),
    save(alice, "# Three", root.id),
  ]);
  const state = await enable({ kind: "notebook", id: root.id });
  const token = secret(state);
  const one = await sharing.read(token, "root", undefined, { limit: 1 });
  const two = await sharing.read(token, "root", undefined, {
    limit: 1,
    cursor: one.nextCursor!,
  });
  const three = await sharing.read(token, "root", undefined, {
    limit: 1,
    cursor: two.nextCursor!,
  });
  assert.deepEqual(
    [one.notes[0]!.id, two.notes[0]!.id, three.notes[0]!.id],
    notes.map((n) => n.id).sort(),
  );
  assert.equal(three.nextCursor, null);
  await assert.rejects(
    sharing.read(token, "root", undefined, { cursor: one.nextCursor! }),
    { code: "invalid_cursor" },
  );
  await assert.rejects(
    sharing.read(token, "notebook", root.id, {
      limit: 1,
      cursor: one.nextCursor!,
    }),
    { code: "invalid_cursor" },
  );
  await assert.rejects(
    sharing.read(token, "root", undefined, {
      limit: 1,
      cursor: `x${one.nextCursor}`,
    }),
    { code: "invalid_cursor" },
  );
  await sharing.change(alice, state.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 1,
    includeDescendants: true,
  });
  await assert.rejects(
    sharing.read(token, "root", undefined, {
      limit: 1,
      cursor: one.nextCursor!,
    }),
    { code: "invalid_cursor" },
  );
});

test("live reads respect edits, archive, expiry, deletion and account state", async () => {
  const hidden = await save(alice, "# Private title");
  const note = await save(
    alice,
    `# Visible\n[Private](/app/memories/${hidden.id})`,
  );
  const state = await enable({ kind: "note", id: note.id });
  const token = secret(state);
  assert.deepEqual((await sharing.read(token)).note!.linkedNoteIds, []);
  const changed = await service.remember(
    alice,
    rememberSchema.parse({
      operationId: randomUUID(),
      id: note.id,
      expectedVersion: 1,
      content: "# Changed",
      retentionDays: 1,
    }),
  );
  assert.equal((await sharing.read(token)).note!.title, "Changed");
  const archived = await service.lifecycle(alice, note.id, "archive", {
    operationId: randomUUID(),
    expectedVersion: changed.version,
  });
  await assert.rejects(sharing.read(token), { code: "not_found" });
  assert.equal(
    (await sharing.get(alice, { kind: "note", id: note.id })).canShare,
    false,
  );
  const restored = await service.lifecycle(alice, note.id, "restore", {
    operationId: randomUUID(),
    expectedVersion: archived.version,
  });
  assert.equal((await sharing.read(token)).note!.title, "Changed");
  await admin("memories")
    .where({ id: note.id })
    .update({ expiresAt: new Date(Date.now() - 1000) });
  await assert.rejects(sharing.read(token), { code: "not_found" });
  await admin("memories")
    .where({ id: note.id })
    .update({ expiresAt: new Date(Date.now() + 86400000) });
  await admin("accounts")
    .where({ id: alice.accountId })
    .update({ status: "disabled" });
  try {
    await assert.rejects(sharing.read(token), { code: "not_found" });
  } finally {
    await admin("accounts")
      .where({ id: alice.accountId })
      .update({ status: "active" });
  }
  await service.forget(alice, {
    operationId: randomUUID(),
    items: [{ id: note.id, expectedVersion: restored.version }],
  });
  await assert.rejects(sharing.read(token), { code: "not_found" });
  const revoked = await admin("public_shares")
    .where({ id: state.direct!.id })
    .first();
  assert(revoked.revokedAt);
  assert.equal(revoked.tokenDigest, null);
  assert.equal(revoked.tokenCiphertext, null);
});

test("public traffic has a separate bounded budget and key rotation permits owner recovery", async () => {
  const note = await save(alice);
  const state = await enable({ kind: "note", id: note.id });
  const changedKey = new Sharing(service, {
    key: "cd".repeat(32),
    siteUrl: "https://grove.example.test",
  });
  assert.equal(
    (await changedKey.get(alice, { kind: "note", id: note.id })).direct!.url,
    null,
  );
  const replacement = await changedKey.change(
    alice,
    state.direct!.id,
    "rotate",
    { operationId: randomUUID(), expectedVersion: 1 },
  );
  assert(replacement.direct!.url);
  await assert.rejects(changedKey.read(secret(state)), { code: "not_found" });
  await admin.raw("SELECT grove_share_admit(?) FROM generate_series(1, 240)", [
    state.direct!.id,
  ]);
  await assert.rejects(changedKey.read(secret(replacement)), {
    code: "rate_limited",
  });
  assert.equal(
    (await changedKey.get(alice, { kind: "note", id: note.id })).direct!.active,
    true,
  );
  const unconfigured = new Sharing(service, {
    siteUrl: "https://grove.example.test",
  });
  assert.equal(
    (await unconfigured.get(alice, { kind: "note", id: note.id })).available,
    false,
  );
  await assert.rejects(unconfigured.read(secret(replacement)), {
    code: "sharing_unavailable",
  });
  await unconfigured.change(alice, state.direct!.id, "revoke", {
    operationId: randomUUID(),
    expectedVersion: 2,
  });
});
after(async () => {
  await Promise.all([db.destroy(), admin.destroy()]);
});

const save = (
  principal: Principal,
  content = "# Shared note",
  projectId: string | null = null,
) =>
  service.remember(
    principal,
    rememberSchema.parse({ operationId: randomUUID(), content, projectId }),
  );

test("concurrent rotation/revocation and an in-flight read cannot revive a completed revocation", async () => {
  const note = await save(alice);
  const state = await enable({ kind: "note", id: note.id });
  const changes = await Promise.allSettled(
    ["rotate", "revoke"].map((action) =>
      sharing.change(alice, state.direct!.id, action as "rotate" | "revoke", {
        operationId: randomUUID(),
        expectedVersion: 1,
      }),
    ),
  );
  assert.equal(changes.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(changes.filter((item) => item.status === "rejected").length, 1);
  await assert.rejects(sharing.read(secret(state)), { code: "not_found" });
  const current = await sharing.get(alice, { kind: "note", id: note.id });
  const live = current.direct!.active
    ? current
    : await sharing.enable(
        alice,
        { kind: "note", id: note.id },
        shareEnableSchema.parse({
          operationId: randomUUID(),
          expectedVersion: current.direct!.version,
          expectedTargetVersion: note.version,
        }),
      );
  const reader = await db.transaction();
  try {
    const { rows } = await reader.raw(
      "SELECT grove_public_share(?, 'root', NULL, NULL, NULL, NULL, 30) AS value",
      [createHash("sha256").update(secret(live)).digest("hex")],
    );
    assert.equal(rows[0].value.note.id, note.id);
    const revoking = sharing.change(alice, live.direct!.id, "revoke", {
      operationId: randomUUID(),
      expectedVersion: live.direct!.version,
    });
    await reader.commit();
    await revoking;
    await assert.rejects(sharing.read(secret(live)), { code: "not_found" });
  } finally {
    if (!reader.isCompleted()) await reader.rollback();
  }
});

test("scope narrowing, moving notes and outside cursors never grant extra access", async () => {
  const root = await notebook("Scope root");
  const child = await notebook("Scope child", root.id);
  const elsewhere = await notebook("Elsewhere");
  const note = await save(alice, "# Mobile note", child.id);
  const state = await enable({ kind: "notebook", id: root.id }, 1, true);
  const direct = await enable({ kind: "note", id: note.id });
  assert.equal(
    (await sharing.read(secret(state), "note", note.id)).note!.id,
    note.id,
  );
  await sharing.change(alice, state.direct!.id, "scope", {
    operationId: randomUUID(),
    expectedVersion: 1,
    includeDescendants: false,
  });
  await assert.rejects(sharing.read(secret(state), "note", note.id), {
    code: "not_found",
  });
  await assert.rejects(sharing.read(secret(state), "notebook", child.id), {
    code: "not_found",
  });
  const moved = await service.remember(
    alice,
    rememberSchema.parse({
      operationId: randomUUID(),
      id: note.id,
      expectedVersion: 1,
      content: note.content,
      projectId: root.id,
    }),
  );
  assert.equal(
    (await sharing.read(secret(state), "note", note.id)).note!.id,
    note.id,
  );
  await service.remember(
    alice,
    rememberSchema.parse({
      operationId: randomUUID(),
      id: note.id,
      expectedVersion: moved.version,
      content: note.content,
      projectId: elsewhere.id,
    }),
  );
  await assert.rejects(sharing.read(secret(state), "note", note.id), {
    code: "not_found",
  });
  assert.equal((await sharing.read(secret(direct))).note!.id, note.id);
});

test("security-definer readers cannot be shadowed with temporary relations", async () => {
  const note = await save(alice);
  const state = await enable({ kind: "note", id: note.id });
  await db.transaction(async (trx) => {
    await trx.raw("CREATE TEMP TABLE public_shares (id uuid) ON COMMIT DROP");
    await trx.raw("CREATE TEMP TABLE accounts (id uuid) ON COMMIT DROP");
    await trx.raw("CREATE TEMP TABLE memories (id uuid) ON COMMIT DROP");
    const { rows } = await trx.raw(
      "SELECT grove_public_share(?, 'root', NULL, NULL, NULL, NULL, 30) AS value",
      [createHash("sha256").update(secret(state)).digest("hex")],
    );
    assert.equal(rows[0].value.note.id, note.id);
  });
});

test("account deletion hides revoked shares and removes rate state using the worker role", async () => {
  const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
  assert(workerUrl, "Use a disposable worker connection");
  const workerDb = createDatabase(workerUrl);
  try {
    const subject = `user_sharing_delete_${randomUUID()}`;
    const { rows } = await db.raw("SELECT * FROM grove_account(?)", [subject]);
    const principal = sessionPrincipal(rows[0].id, subject);
    const note = await save(principal);
    const state = await sharing.enable(
      principal,
      { kind: "note", id: note.id },
      shareEnableSchema.parse({
        operationId: randomUUID(),
        expectedVersion: 0,
        expectedTargetVersion: 1,
      }),
    );
    await sharing.read(secret(state));
    assert.equal(
      (await admin("public_share_rates").where({ bucket: state.direct!.id }))
        .length,
      1,
    );
    await service.deleteAccount(principal);
    await assert.rejects(sharing.read(secret(state)), { code: "not_found" });
    await new MemoryService(workerDb, service.cursorSecret).maintenance(
      async () => {},
    );
    for (const table of ["public_shares", "public_share_operations"])
      assert.equal(
        (await tenant(db, principal.accountId, (trx) => trx(table))).length,
        0,
      );
    assert.equal(
      (await admin("public_share_rates").where({ bucket: state.direct!.id }))
        .length,
      0,
    );
  } finally {
    await workerDb.destroy();
  }
});

test("invalid public tokens consume a shared budget without charging the owner", async () => {
  const note = await save(alice);
  const before = await admin("rate_buckets")
    .where({ accountId: alice.accountId })
    .select("*");
  await admin.raw(
    "INSERT INTO public_share_rates(bucket, minute, count) VALUES('global', date_trunc('minute', now()), 1200) ON CONFLICT(bucket, minute) DO UPDATE SET count = 1200",
  );
  try {
    const app = createApp({
      memories: service,
      shareLinkKey: "ab".repeat(32),
      auth: {
        async principal() {
          return alice;
        },
      },
      origin: "https://api.example.test",
      siteUrl: "https://grove.example.test",
      issuer: "https://clerk.example.test",
      webhookSecret: "unused",
      ready: async () => {},
    });
    const response = await app.request("/public/shares/not-a-capability");
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.deepEqual(
      await admin("rate_buckets")
        .where({ accountId: alice.accountId })
        .select("*"),
      before,
    );
    assert.equal(
      (await sharing.get(alice, { kind: "note", id: note.id })).target.id,
      note.id,
    );
  } finally {
    await admin("public_share_rates").where({ bucket: "global" }).delete();
  }
});

test("share storage enforces tenant isolation, same-owner targets and explicit target shape", async () => {
  const mine = await save(alice);
  const foreign = await save(bob);
  const row = {
    id: randomUUID(),
    accountId: alice.accountId,
    memoryId: mine.id,
    tokenDigest: "a".repeat(64),
    tokenCiphertext: "encrypted-fixture",
  };
  await tenant(db, alice.accountId, (trx) => trx("public_shares").insert(row));
  assert.equal((await db("public_shares")).length, 0);
  assert.equal(
    (
      await tenant(db, bob.accountId, (trx) =>
        trx("public_shares").where({ id: row.id }),
      )
    ).length,
    0,
  );
  await assert.rejects(
    tenant(db, alice.accountId, (trx) =>
      trx("public_shares").insert({
        ...row,
        id: randomUUID(),
        memoryId: foreign.id,
        tokenDigest: "b".repeat(64),
      }),
    ),
    /foreign key/,
  );
  await assert.rejects(
    tenant(db, bob.accountId, (trx) =>
      trx("public_shares").insert({
        ...row,
        id: randomUUID(),
        tokenDigest: "b".repeat(64),
      }),
    ),
    /row-level security/,
  );
  await assert.rejects(
    tenant(db, alice.accountId, (trx) =>
      trx("public_shares").insert({
        ...row,
        id: randomUUID(),
        memoryId: null,
        tokenDigest: "b".repeat(64),
      }),
    ),
    /check constraint/,
  );
  await assert.rejects(
    tenant(db, alice.accountId, (trx) =>
      trx("public_shares")
        .where({ id: row.id })
        .update({ includeDescendants: true }),
    ),
    /check constraint/,
  );
  await assert.rejects(
    db("public_share_rates").select("*"),
    /permission denied/,
  );
  const { rows } = await admin.raw(
    "SELECT has_function_privilege('grove_worker', 'grove_public_share(text,text,uuid,uuid,uuid,integer,integer)', 'EXECUTE') AS permitted",
  );
  assert.equal(rows[0].permitted, false);
  await tenant(db, alice.accountId, (trx) =>
    trx("memories").where({ id: mine.id }).delete(),
  );
  assert.equal(
    (
      await tenant(db, alice.accountId, (trx) =>
        trx("public_shares").where({ id: row.id }),
      )
    ).length,
    0,
  );
});

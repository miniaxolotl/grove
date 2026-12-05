import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createDatabase } from "@lib/database";
import { MemoryService, sessionPrincipal } from "@lib/memory";
import { captureCommentSelection } from "@lib/shared/comment-passages";
import { rememberSchema } from "@lib/shared/contracts";
import { commentPageSize } from "@lib/shared/note-comments";
import { createApp } from "../../packages/api/src/app.ts";

const db = createDatabase(process.env.TEST_DATABASE_URL!);
const service = new MemoryService(db, "comment-test");
after(() => db.destroy());
async function owner() {
  const subject = `comments_${randomUUID()}`;
  const { rows } = await db.raw("SELECT * FROM grove_account(?)", [subject]);
  return sessionPrincipal(rows[0].id, subject);
}
test("private discussions survive note edits, retry exactly once and delete independently", async () => {
  const session = await owner(),
    stranger = await owner();
  const note = await service.remember(
    session,
    rememberSchema.parse({
      operationId: randomUUID(),
      content: "Field notes\n\nReview winter dates.",
      kind: "fact",
      source: { agent: "website" },
    }),
  );
  const selection = await captureCommentSelection(note.content, {
    from: 20,
    to: 26,
  });
  assert(selection);
  const create = {
    action: "create",
    operationId: randomUUID(),
    noteVersion: 1,
    selection,
    body: "Which dates?",
  };
  const { threadId } = await service.changeComment(session, note.id, create);
  assert.deepEqual(await service.changeComment(session, note.id, create), {
    threadId,
  });
  assert.equal((await service.comments(session, note.id)).noteVersion, 1);
  await assert.rejects(service.comments(stranger, note.id), { status: 404 });
  await assert.rejects(service.comments({ ...session, type: "key" }, note.id), {
    status: 403,
  });
  const reply = {
    action: "reply",
    operationId: randomUUID(),
    threadId,
    threadVersion: 1,
    body: "January.",
  };
  await service.changeComment(session, note.id, reply);
  await service.changeComment(session, note.id, reply);
  assert.equal(
    (await service.commentMessages(session, note.id, threadId)).messages.length,
    2,
  );
  await assert.rejects(
    service.changeComment(session, note.id, {
      ...reply,
      operationId: randomUUID(),
    }),
    { status: 409 },
  );
  await service.updateMemory(session, {
    capture: "explicit",
    id: note.id,
    expectedVersion: 1,
    operationId: randomUUID(),
    content: "# " + note.content,
  });
  assert.deepEqual(
    (await service.comments(session, note.id)).threads[0].range,
    { from: 22, to: 28 },
  );
  await service.changeComment(session, note.id, {
    action: "delete-reply",
    operationId: randomUUID(),
    threadId,
    threadVersion: 2,
    messageId: reply.operationId,
  });
  assert.equal(
    (await service.commentMessages(session, note.id, threadId)).messages.length,
    1,
  );
  await service.changeComment(session, note.id, {
    action: "delete",
    operationId: randomUUID(),
    threadId,
    threadVersion: 3,
  });
  assert.deepEqual((await service.comments(session, note.id)).threads, []);
  await assert.rejects(service.commentMessages(session, note.id, threadId), {
    status: 404,
  });
});

test("message pages use the thread version and archived notes keep read-only discussions", async () => {
  const session = await owner();
  const note = await service.remember(
    session,
    rememberSchema.parse({ operationId: randomUUID(), content: "Field notes" }),
  );
  const selection = await captureCommentSelection(note.content, {
    from: 0,
    to: 5,
  });
  assert(selection);
  const { threadId } = await service.changeComment(session, note.id, {
    action: "create",
    operationId: randomUUID(),
    selection,
    noteVersion: 1,
    body: "Start",
  });
  for (let version = 1; version <= commentPageSize; version++)
    await service.changeComment(session, note.id, {
      action: "reply",
      operationId: randomUUID(),
      threadVersion: version,
      threadId,
      body: `Reply ${version}`,
    });
  const first = await service.commentMessages(session, note.id, threadId);
  assert.equal(first.messages.length, commentPageSize);
  assert(first.hasMore);
  await assert.rejects(
    service.commentMessages(session, note.id, threadId, {
      page: 1,
      version: 1,
    }),
    { status: 409 },
  );
  const last = await service.commentMessages(session, note.id, threadId, {
    page: 1,
    version: commentPageSize + 1,
  });
  assert.deepEqual(
    last.messages.map((m) => m.body),
    [`Reply ${commentPageSize}`],
  );
  assert.equal(last.hasMore, false);
  await service.lifecycle(session, note.id, "archive", {
    operationId: randomUUID(),
    expectedVersion: 1,
  });
  assert.deepEqual(
    (await service.comments(session, note.id)).threads[0].range,
    { from: 0, to: 5 },
  );
  await assert.rejects(
    service.changeComment(session, note.id, {
      action: "resolve",
      resolved: true,
      threadId,
      operationId: randomUUID(),
      threadVersion: commentPageSize + 1,
    }),
    { status: 409 },
  );
  await service.forget(session, {
    operationId: randomUUID(),
    items: [{ id: note.id, expectedVersion: 2 }],
  });
  await assert.rejects(service.comments(session, note.id), { status: 404 });
});

test("comment HTTP routes enforce the session and serve versioned pages privately", async () => {
  const session = await owner();
  const note = await service.remember(
    session,
    rememberSchema.parse({ operationId: randomUUID(), content: "Brief" }),
  );
  let principal = session;
  const app = createApp({
    memories: service,
    auth: { principal: async () => principal },
    origin: "https://api.example.test",
    siteUrl: "https://grove.example.test",
    issuer: "https://clerk.example.test",
    webhookSecret: "unused",
    ready: async () => {},
  });
  const path = `/v1/memories/${note.id}/comments`;
  const operationId = randomUUID();
  const selection = await captureCommentSelection(note.content, {
    from: 0,
    to: 5,
  });
  const create = await app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "create",
      operationId,
      selection,
      noteVersion: 1,
      body: "Review this.",
    }),
  });
  assert.equal(create.status, 200);
  const listing = await app.request(path);
  assert.match(listing.headers.get("cache-control") ?? "", /private.*no-store/);
  assert.deepEqual(
    (await listing.json()).data.threads.map((t: { id: string }) => t.id),
    [operationId],
  );
  const page = await app.request(`${path}/${operationId}?page=0&version=1`);
  assert.equal((await page.json()).data.messages[0].body, "Review this.");
  assert.equal(
    (await app.request(`${path}/${operationId}?page=-1`)).status,
    400,
  );
  principal = { ...session, type: "key", connectionId: randomUUID() };
  assert.equal((await app.request(path)).status, 403);
  assert.equal((await app.request(`${path}/${operationId}`)).status, 403);
});

test("an ambiguous revision keeps the original excerpt until explicit version-checked reattachment", async () => {
  const session = await owner();
  const note = await service.remember(
    session,
    rememberSchema.parse({ operationId: randomUUID(), content: "go go" }),
  );
  const selection = await captureCommentSelection(note.content, {
    from: 3,
    to: 5,
  });
  assert(selection);
  const { threadId } = await service.changeComment(session, note.id, {
    action: "create",
    operationId: randomUUID(),
    noteVersion: 1,
    selection,
    body: "Which one?",
  });
  const updated = await service.updateMemory(session, {
    id: note.id,
    expectedVersion: 1,
    capture: "explicit",
    operationId: randomUUID(),
    content: "go north",
  });
  const original = (await service.comments(session, note.id)).threads[0];
  assert.equal(original.excerpt, "go");
  assert.equal(original.range, null);
  const next = await captureCommentSelection(updated.content, {
    from: 3,
    to: 8,
  });
  assert(next);
  const reattach = {
    action: "reattach",
    operationId: randomUUID(),
    threadId,
    threadVersion: 1,
    noteVersion: updated.version,
    selection: next,
  };
  await service.changeComment(session, note.id, {
    action: "resolve",
    operationId: randomUUID(),
    threadId,
    threadVersion: 1,
    resolved: true,
  });
  await assert.rejects(service.changeComment(session, note.id, reattach), {
    status: 409,
  });
  await assert.rejects(
    service.changeComment(session, note.id, {
      ...reattach,
      threadVersion: 2,
      noteVersion: 1,
    }),
    { status: 409 },
  );
  await service.changeComment(session, note.id, {
    ...reattach,
    threadVersion: 2,
  });
  const attached = (await service.comments(session, note.id)).threads[0];
  assert.equal(attached.excerpt, "go");
  assert.equal(attached.resolved, true);
  assert.deepEqual(attached.range, { from: 3, to: 8 });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createDatabase } from "@lib/database";
import { MemoryService, sessionPrincipal } from "@lib/memory";
import { captureCommentSelection } from "@lib/shared/comment-passages";
import { rememberSchema } from "@lib/shared/contracts";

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
    (await service.commentMessages(session, note.id, threadId)).length,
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
    (await service.commentMessages(session, note.id, threadId)).length,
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

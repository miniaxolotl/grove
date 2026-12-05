import assert from "node:assert/strict";
import { test } from "node:test";
import { CommentDrafts } from "../../src/lib/comment-drafts";

test("a delayed reply acknowledgement cannot erase later typing or another thread's reply", () => {
  const drafts = new CommentDrafts();
  const pending = {
    action: "reply",
    operationId: "op",
    threadId: "field",
    threadVersion: 1,
    body: "Monday",
  } as const;
  drafts.set("note", "field", "Monday", pending);
  drafts.set("note", "field", "Tuesday");
  drafts.set("note", "equipment", "Bring a charger");
  drafts.settle("note", "field", pending, true);
  drafts.settle("note", "field", pending, true);
  assert.deepEqual(drafts.get("note", "field"), {
    text: "Tuesday",
    pending: undefined,
  });
  assert.equal(drafts.get("note", "equipment")?.text, "Bring a charger");
  drafts.forget();
  drafts.settle("note", "field", pending, false);
  assert.equal(drafts.get("note", "field"), undefined);
});

test("typing the same reply again while the first post is pending retains the new draft", () => {
  const drafts = new CommentDrafts();
  const sent = {
    action: "reply",
    operationId: "first",
    threadId: "dates",
    threadVersion: 1,
    body: "Agreed",
  } as const;
  drafts.set("note", "dates", "Agreed", sent);
  drafts.set("note", "dates", "");
  drafts.set("note", "dates", "Agreed");
  drafts.set("note", "dates", "Agreed", sent);
  drafts.settle("note", "dates", sent, true);
  assert.equal(drafts.get("note", "dates")?.text, "Agreed");
  assert.equal(drafts.get("note", "dates")?.pending, undefined);
});

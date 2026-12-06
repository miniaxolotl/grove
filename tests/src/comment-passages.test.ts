import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  captureCommentSelection,
  commentPassageMapper,
  matchesCommentSelection,
} from "@lib/shared/comment-passages";

test("comments verify the raw source behind an LF editor selection", async () => {
  const source = "A\r\n🪴\r\nB\rC";
  const selection = await captureCommentSelection(source, { from: 2, to: 8 });
  assert.deepEqual(selection, {
    from: 3,
    to: 10,
    digest: createHash("sha256").update("🪴\r\nB\rC").digest("hex"),
  });
  assert(selection);
  assert(await matchesCommentSelection(source, selection));
  assert.equal(
    await matchesCommentSelection(source + "!", { ...selection, to: 11 }),
    false,
  );
  for (const range of [
    { from: 2, to: 2 },
    { from: 3, to: 5 },
    { from: 2, to: 12 },
  ])
    assert.equal(await captureCommentSelection(source, range), null);
  assert.equal(
    await matchesCommentSelection(source, { ...selection, from: 2 }),
    false,
  );
});

test("an inferred deletion cannot choose which duplicate survived", () => {
  const map = commentPassageMapper("A go go Z", "A go Z");
  assert.equal(map({ from: 2, to: 4 }), null);
  assert.equal(map({ from: 5, to: 7 }), null);
  assert.deepEqual(map({ from: 8, to: 9 }), { from: 5, to: 6 });
  assert.equal(
    commentPassageMapper("go go Z", "go Y")({ from: 0, to: 2 }),
    null,
  );
});

test("remapped endpoints cannot fall inside a newly formed CRLF", () => {
  const suffix = commentPassageMapper("a\nb", "a\r\nb");
  assert.equal(suffix({ from: 1, to: 2 }), null);
  assert.deepEqual(suffix({ from: 2, to: 3 }), { from: 3, to: 4 });
  assert.equal(
    commentPassageMapper("a\rb", "a\r\nb")({ from: 0, to: 2 }),
    null,
  );
});

test("insertions on either edge exclude the new text, even for a repeated passage", () => {
  const before = "open\nopen";
  const range = { from: 5, to: 9 };
  assert.deepEqual(commentPassageMapper(before, "open\n[open")(range), {
    from: 6,
    to: 10,
  });
  assert.deepEqual(commentPassageMapper(before, before + "]")(range), range);
  assert.deepEqual(commentPassageMapper(before, before)(range), range);
  assert.equal(commentPassageMapper(before, "open\nclosed")(range), null);
});

test("coalesced edits preserve unique unchanged context but not an isolated pasted quote", () => {
  const context =
    "This paragraph records a promised delivery date in the original agreement.";
  const before = `Header\n${context}\nFooter`;
  const start = before.indexOf("date");
  const range = { from: start, to: start + 4 };
  assert.deepEqual(
    commentPassageMapper(before, `Title\n${context}\nEnd`)(range),
    { from: start - 1, to: start + 3 },
  );
  assert.equal(
    commentPassageMapper(
      before,
      "Title\nA date belongs elsewhere.\nEnd",
    )(range),
    null,
  );
});

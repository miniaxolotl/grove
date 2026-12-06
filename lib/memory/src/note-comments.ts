import type { Knex } from "@lib/database";
import { GroveError } from "@lib/shared/contracts";
import {
  commentPassageMapper,
  matchesCommentSelection,
} from "@lib/shared/comment-passages";
import {
  commentLimits,
  commentPageSize,
  type CommentIndex,
  type CommentMutation,
  type CommentPage,
} from "@lib/shared/note-comments";

const threads = "note_comment_threads";
const messages = "note_comment_messages";
const missing = () => new GroveError("not_found", "Comment unavailable", 404);
const conflict = () =>
  new GroveError(
    "version_conflict",
    "The discussion changed. Reload comments.",
    409,
  );
const passageChanged = () =>
  new GroveError(
    "version_conflict",
    "The passage changed. Select it again.",
    409,
  );

export async function commentNote(
  trx: Knex.Transaction,
  id: string,
  write: boolean,
) {
  const note = await trx("memories")
    .where({ id })
    .where((q) =>
      q.whereNull("expiresAt").orWhere("expiresAt", ">", trx.fn.now()),
    )
    .first("id", "accountId", "version", "status", "content");
  if (!note) throw missing();
  if (write && note.status !== "active")
    throw new GroveError(
      "note_inactive",
      "Restore the note before commenting.",
      409,
    );
  return note as {
    id: string;
    accountId: string;
    version: number;
    content: string;
  };
}
export async function commentIndex(
  trx: Knex.Transaction,
  memoryId: string,
  noteVersion: number,
): Promise<CommentIndex> {
  const rows = await trx(threads)
    .where({ memoryId })
    .select(
      "id",
      "version",
      "resolved",
      "excerpt",
      "mappedVersion",
      "rangeStart",
      "rangeEnd",
      trx(messages)
        .select(trx.raw("left(??, 100)", ["body"]))
        .where(`${messages}.threadId`, trx.ref(`${threads}.id`))
        .where({ memoryId, root: true })
        .as("opening"),
    )
    .orderBy("rangeStart")
    .orderBy("rangeEnd")
    .orderBy("id");
  return {
    noteVersion,
    threads: rows.map((row) => ({
      id: row.id,
      version: row.version,
      resolved: row.resolved,
      excerpt: row.excerpt,
      opening: row.opening,
      range:
        row.mappedVersion === noteVersion && row.rangeStart !== null
          ? { from: row.rangeStart, to: row.rangeEnd }
          : null,
    })),
  };
}
export async function commentMessages(
  trx: Knex.Transaction,
  memoryId: string,
  threadId: string,
  page: number,
  version?: number,
): Promise<CommentPage> {
  const thread = await trx(threads)
    .where({ memoryId, id: threadId })
    .first("version");
  if (!thread) throw missing();
  if (version !== undefined && version !== thread.version) throw conflict();
  const rows = await trx(messages)
    .where({ memoryId, threadId })
    .orderBy("root", "desc")
    .orderBy("createdAt")
    .orderBy("id")
    .offset(page * commentPageSize)
    .limit(commentPageSize + 1)
    .select("id", "root", "body");
  return {
    messages: rows.slice(0, commentPageSize),
    hasMore: rows.length > commentPageSize,
  };
}

export async function writeComment(
  trx: Knex.Transaction,
  note: Awaited<ReturnType<typeof commentNote>>,
  input: CommentMutation,
) {
  const memoryId = note.id,
    accountId = note.accountId;
  const threadId =
    input.action === "create" ? input.operationId : input.threadId;
  const thread = () => trx(threads).where({ memoryId, id: threadId });
  const replies = () => trx(messages).where({ memoryId, threadId });
  if (
    "selection" in input &&
    (input.noteVersion !== note.version ||
      !(await matchesCommentSelection(note.content, input.selection)))
  )
    throw passageChanged();
  if (input.action === "create") {
    const count = await trx(threads)
      .where({ memoryId })
      .count("* as count")
      .first();
    if (Number(count?.count) >= commentLimits.threads)
      throw new GroveError(
        "comment_limit",
        "This note has too many discussions.",
        409,
      );
    const { from, to } = input.selection;
    await trx(threads).insert({
      accountId,
      memoryId,
      id: threadId,
      originVersion: note.version,
      originStart: from,
      originEnd: to,
      mappedVersion: note.version,
      rangeStart: from,
      rangeEnd: to,
      excerpt: note.content
        .slice(from, Math.min(to, from + 180))
        .replace(/[\uD800-\uDBFF]$/, ""),
    });
    await trx(messages).insert({
      accountId,
      memoryId,
      threadId,
      id: input.operationId,
      body: input.body,
      root: true,
    });
    return { threadId };
  }
  const current = await thread().first("version", "resolved");
  if (!current) throw missing();
  if (current.version !== input.threadVersion) throw conflict();
  const patch: Record<string, unknown> = { version: current.version + 1 };
  switch (input.action) {
    case "resolve":
      patch.resolved = input.resolved;
      break;
    case "reattach":
      Object.assign(patch, {
        rangeStart: input.selection.from,
        rangeEnd: input.selection.to,
        mappedVersion: note.version,
      });
      break;
    case "delete":
      await thread().delete();
      return { threadId };
    case "reply": {
      if (current.resolved)
        throw new GroveError(
          "thread_resolved",
          "Reopen the discussion before replying.",
          409,
        );
      const count = await replies().count("* as count").first();
      if (Number(count?.count) >= commentLimits.messages)
        throw new GroveError(
          "comment_limit",
          "This discussion has too many replies.",
          409,
        );
      await trx(messages).insert({
        accountId,
        memoryId,
        threadId,
        id: input.operationId,
        body: input.body,
      });
      break;
    }
    case "edit":
    case "delete-reply": {
      const message = () => replies().where({ id: input.messageId });
      const row = await message().first("root");
      if (!row || (row.root && input.action === "delete-reply"))
        throw missing();
      if (input.action === "edit") await message().update({ body: input.body });
      else await message().delete();
      break;
    }
  }
  await thread().update(patch);
  return { threadId };
}

/** Metadata-only revisions have already been advanced by the database trigger. */
export async function remapCommentThreads(
  trx: Knex.Transaction,
  note: { id: string; version: number; content: string },
) {
  if (note.version === 1) return;
  const rows = await trx(threads)
    .where({ memoryId: note.id, mappedVersion: note.version - 1 })
    .whereNotNull("rangeStart")
    .select("id", "rangeStart", "rangeEnd");
  if (!rows.length) return;
  const previous = await trx("memory_revisions")
    .where({ memoryId: note.id, version: note.version - 1 })
    .first("content");
  const map = previous
    ? commentPassageMapper(previous.content, note.content)
    : () => null;
  for (const row of rows) {
    const range = map({ from: row.rangeStart, to: row.rangeEnd });
    await trx(threads)
      .where({ memoryId: note.id, id: row.id })
      .update({
        rangeStart: range?.from ?? null,
        rangeEnd: range?.to ?? null,
        mappedVersion: note.version,
      });
  }
}

import type { SourceEdit } from "@lib/shared/document-edits";
import { createHash } from "node:crypto";
import { GroveError } from "@lib/shared/contracts";
import type { Knex } from "@lib/database";
import {
  revisionGroup,
  type RevisionEdit,
  type PreviousRevision,
} from "./revision-groups.ts";
import {
  createDocument,
  validateDocument,
  compareDocuments,
  type StructuredDocument,
} from "@lib/shared/documents";

/** Deterministic lazy legacy conversion; no writes, queued bulk work or history rewrite. */
export async function revisionDocument(
  trx: Knex.Transaction,
  noteId: string,
  version: number,
): Promise<StructuredDocument> {
  const row = await trx("memory_revisions")
    .where({ memoryId: noteId, version })
    .first("document", "content");
  if (!row) throw new GroveError("not_found", "Note revision unavailable", 404);
  if (row.document) {
    const doc = await validateDocument(row.document);
    if (
      doc.noteId !== noteId ||
      doc.revision !== version ||
      doc.blocks.map((b) => b.source).join("") !== row.content
    )
      throw new Error("Document projection mismatch");
    return doc;
  }
  const earlier = await trx("memory_revisions")
    .where({ memoryId: noteId })
    .where("version", "<", version)
    .whereNotNull("document")
    .orderBy("version", "desc")
    .first("document");
  return reconcileDocument(
    noteId,
    version,
    row.content,
    earlier ? await validateDocument(earlier.document) : undefined,
  );
}

/** Follow an untouched heading or a single-line edit inside its boundaries. */
function mappedHeading(from: number, length: number, edits: SourceEdit[]) {
  let to = from + length;
  for (const edit of edits) {
    const delta = edit.text.length - (edit.to - edit.from);
    if (edit.to <= from) {
      from += delta;
      to += delta;
    } else if (edit.from < to) {
      if (
        edit.from <= from ||
        edit.to > to ||
        /[\r\n]/.test(edit.oldText + edit.text)
      )
        return;
      to += delta;
    }
  }
  return from;
}

function headingPositions(blocks: StructuredDocument["blocks"]) {
  let offset = 0;
  return blocks.flatMap((block, index) => {
    const from = offset;
    offset += block.source.length;
    return block.kind === "heading"
      ? [{ index, from, text: block.source.trimEnd() }]
      : [];
  });
}

export async function reconcileDocument(
  noteId: string,
  version: number,
  source: string,
  previous?: StructuredDocument,
  edits?: SourceEdit[],
): Promise<StructuredDocument> {
  const doc = await createDocument({ noteId, revision: version, source });
  const used = new Set<string>();
  const assign = (next: number, old: number) => {
    if (!used.has(previous!.blocks[old].id)) {
      doc.blocks[next].id = previous!.blocks[old].id;
      used.add(doc.blocks[next].id);
    }
  };
  let start = 0,
    end = 0;
  if (previous) {
    const before = headingPositions(previous.blocks);
    const after = headingPositions(doc.blocks);
    // Full-body writers don't supply splices. A single changed non-heading
    // block with the same partition cannot move any of the heading blocks.
    const changed = doc.blocks.filter(
      (block, i) =>
        block.source !== previous.blocks[i]?.source ||
        block.kind !== previous.blocks[i]?.kind,
    );
    const sameLayout =
      !edits &&
      previous.blocks.length === doc.blocks.length &&
      (changed.length === 0 ||
        (changed.length === 1 &&
          changed[0].kind !== "heading" &&
          before.length === after.length));
    // Verified source splices distinguish identical headings. For legacy
    // replacements and moves only unambiguous, unchanged headings match.
    for (const heading of before) {
      if (sameLayout) {
        assign(heading.index, heading.index);
        continue;
      }
      const from =
        edits && mappedHeading(heading.from, heading.text.length, edits);
      const match = after.find((h) => h.from === from);
      if (match && !used.has(doc.blocks[match.index].id))
        assign(match.index, heading.index);
    }
    for (const heading of after) {
      if (used.has(doc.blocks[heading.index].id)) continue;
      const matches = before.filter((h) => h.text === heading.text);
      if (
        matches.length === 1 &&
        after.filter((h) => h.text === heading.text).length === 1
      )
        assign(heading.index, matches[0].index);
    }
    while (
      start < doc.blocks.length &&
      start < previous.blocks.length &&
      doc.blocks[start].source === previous.blocks[start].source
    ) {
      if (doc.blocks[start].kind !== "heading") assign(start, start);
      start++;
    }
    while (
      end < doc.blocks.length - start &&
      end < previous.blocks.length - start &&
      doc.blocks[doc.blocks.length - end - 1].source ===
        previous.blocks[previous.blocks.length - end - 1].source
    ) {
      if (doc.blocks[doc.blocks.length - end - 1].kind !== "heading")
        assign(doc.blocks.length - end - 1, previous.blocks.length - end - 1);
      end++;
    }
    for (let i = start; i < doc.blocks.length - end; i++) {
      if (doc.blocks[i].kind === "heading") continue;
      const matches = previous.blocks
        .map((b, j) => ({ b, j }))
        .filter(
          ({ b }) => b.source === doc.blocks[i].source && !used.has(b.id),
        );
      if (
        matches.length === 1 &&
        doc.blocks.filter((b) => b.source === doc.blocks[i].source).length === 1
      )
        assign(i, matches[0].j);
    }
    const old = previous.blocks.filter((b) => !used.has(b.id));
    const next = doc.blocks.filter((b) => !used.has(b.id));
    if (
      old.length === 1 &&
      next.length &&
      old[0].kind !== "heading" &&
      next[0].kind !== "heading"
    ) {
      next[0].id = old[0].id;
      used.add(old[0].id);
    }
  }
  for (const [i, block] of doc.blocks.entries()) {
    if (used.has(block.id)) continue;
    const h = createHash("sha256")
      .update(JSON.stringify([noteId, version, i, block.source]))
      .digest("hex");
    block.id = `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  }
  // The public core validates the exact same hash layout at its boundary.
  doc.hash = createHash("sha256")
    .update(
      JSON.stringify([
        1,
        noteId,
        doc.blocks.map((b) => [b.id, b.kind, b.source]),
      ]),
    )
    .digest("hex");
  return validateDocument(doc);
}

export async function documentRevisionValues(
  trx: Knex.Transaction,
  row: { id: string; version: number; content: string },
  edit?: RevisionEdit,
  splices?: SourceEdit[],
) {
  const previousRow =
    row.version > 1
      ? await trx("memory_revisions")
          .where({ memoryId: row.id, version: row.version - 1 })
          .first(
            "version",
            "content",
            "createdAt",
            "revisionGroup",
            trx.raw("CURRENT_TIMESTAMP AS saved_at"),
          )
      : undefined;
  const previous = previousRow
    ? await revisionDocument(trx, row.id, row.version - 1)
    : undefined;
  const document = await reconcileDocument(
    row.id,
    row.version,
    row.content,
    previous,
    splices,
  );
  return {
    revisionGroup: JSON.stringify(
      revisionGroup(
        row.version,
        document,
        previousRow?.savedAt ?? new Date(),
        previousRow as PreviousRevision | undefined,
        previous,
        edit,
      ),
    ),
    document: JSON.stringify(document),
    change: previous
      ? JSON.stringify(await compareDocuments(previous, document))
      : null,
  };
}

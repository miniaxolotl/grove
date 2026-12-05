import { hashSource } from "./source-hash.ts";

export type PassageRange = { from: number; to: number };
export type CommentSelection = PassageRange & { digest: string };

function splitsCharacter(source: string, offset: number) {
  // UTF-16 surrogate pairs and the editor's single CRLF line break are atomic.
  return (
    (source.charCodeAt(offset) >= 0xdc00 &&
      source.charCodeAt(offset) <= 0xdfff) ||
    (source[offset - 1] === "\r" && source[offset] === "\n")
  );
}

function validRange(source: string, { from, to }: PassageRange) {
  return (
    Number.isSafeInteger(from) &&
    Number.isSafeInteger(to) &&
    from >= 0 &&
    from < to &&
    to <= source.length &&
    !splitsCharacter(source, from) &&
    !splitsCharacter(source, to)
  );
}

/** Translate LF-normalized CodeMirror selection offsets into the saved source. */
export async function captureCommentSelection(
  source: string,
  editorRange: PassageRange,
): Promise<CommentSelection | null> {
  let { from, to } = editorRange;
  // Every CRLF starting before an endpoint adds one saved unit. Compare against
  // the adjusted endpoint as we walk, so earlier CRLFs are counted exactly once.
  for (const match of source.matchAll(/\r\n/g)) {
    if (match.index >= to) break;
    if (match.index < from) from++;
    to++;
  }
  if (!validRange(source, { from, to })) return null;
  return { from, to, digest: await hashSource(source.slice(from, to)) };
}

export async function matchesCommentSelection(
  source: string,
  selection: CommentSelection,
) {
  return (
    validRange(source, selection) &&
    (await hashSource(source.slice(selection.from, selection.to))) ===
      selection.digest
  );
}

function uniqueOffset(source: string, text: string) {
  const first = source.indexOf(text);
  return first >= 0 && source.indexOf(text, first + 1) === -1 ? first : -1;
}

/**
 * Compute unchanged edges once per save, even for a note with many comments.
 * Find the edges independently: an inferred deletion in "go go" -> "go"
 * can be placed at either end. Only the non-ambiguous parts of each edge
 * are safe to map. Coordinates refer to the exact saved Markdown throughout.
 */
export function commentPassageMapper(before: string, after: string) {
  if (before === after)
    return (range: PassageRange) => (validRange(before, range) ? range : null);
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  let suffix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  while (
    suffix < shortest &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  const prefixEnd = Math.min(prefix, shortest - suffix);
  const suffixStart = before.length - Math.min(suffix, shortest - prefix);
  const delta = after.length - before.length;
  function destination(from: number, length: number) {
    const range = { from, to: from + length };
    return validRange(after, range) ? range : null;
  }
  function unchangedOccurrence(from: number, length: number) {
    if (from + length <= prefixEnd) return from;
    if (from >= suffixStart) return from + delta;
    return -1;
  }
  return (range: PassageRange): PassageRange | null => {
    if (!validRange(before, range)) return null;
    const quote = before.slice(range.from, range.to);
    const mapped = unchangedOccurrence(range.from, quote.length);
    if (mapped >= 0) {
      // A second edit elsewhere can mask the ambiguous overlap at an edge.
      // Require all identical occurrences to survive at their mapped offsets.
      let oldOffset = before.indexOf(quote);
      let newOffset = after.indexOf(quote);
      let occurrences = 0;
      while (oldOffset >= 0) {
        // Bound overlapping searches on long runs of identical source.
        if (++occurrences > 64) return null;
        if (
          newOffset < 0 ||
          unchangedOccurrence(oldOffset, quote.length) !== newOffset
        )
          return null;
        oldOffset = before.indexOf(quote, oldOffset + 1);
        newOffset = after.indexOf(quote, newOffset + 1);
      }
      return newOffset < 0 ? destination(mapped, quote.length) : null;
    }
    // Distant edits may have been saved as one replacement. Preserve an intact
    // interior passage only with unchanged surrounding source on both sides.
    // An isolated reappearance of the selected words is not enough.
    const from = Math.max(0, range.from - 24);
    const to = Math.min(before.length, range.to + 24);
    if (from === range.from || to === range.to) return null;
    const context = before.slice(from, to);
    if (uniqueOffset(before, context) !== from) return null;
    const match = uniqueOffset(after, context);
    if (match < 0) return null;
    return destination(match + range.from - from, quote.length);
  };
}

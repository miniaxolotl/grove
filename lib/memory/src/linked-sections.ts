import type { StructuredDocument } from "@lib/shared/documents";
import { noteHeadings } from "@lib/shared/note-headings";
import type { LinkedSection, SectionIndex } from "@lib/shared/linked-sections";

export function readSections(
  document: StructuredDocument,
  expiresAt: string | null,
  headingId?: string,
): SectionIndex | LinkedSection | null {
  const source = document.blocks.map((block) => block.source).join("");
  const byPosition = new Map(
    noteHeadings(source).map((heading) => [heading.from, heading]),
  );
  let offset = 0;
  const headings = document.blocks.flatMap((block) => {
    const from = offset;
    offset += block.source.length;
    const heading = byPosition.get(from);
    return block.kind === "heading" && heading
      ? [
          {
            id: block.id,
            title: heading.title.slice(0, 180).replace(/[\uD800-\uDBFF]$/, ""),
            level: heading.level,
            anchor: heading.id,
            from,
          },
        ]
      : [];
  });
  const metadata = { version: document.revision, expiresAt };
  const describe = ({
    id,
    title,
    level,
    anchor,
  }: (typeof headings)[number]) => ({ id, title, level, anchor });
  if (!headingId) return { ...metadata, headings: headings.map(describe) };
  const index = headings.findIndex((heading) => heading.id === headingId);
  if (index < 0) return null;
  const heading = headings[index];
  const end =
    headings.slice(index + 1).find((other) => other.level <= heading.level)
      ?.from ?? source.length;
  return {
    ...metadata,
    heading: describe(heading),
    content:
      end - heading.from <= 24_000 ? source.slice(heading.from, end) : null,
  };
}

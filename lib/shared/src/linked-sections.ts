import { parseGroveLink } from "./internal-links.ts";

export type SectionHeading = {
  id: string;
  title: string;
  level: number;
  anchor: string;
};
export type SectionIndex = {
  headings: SectionHeading[];
  version: number;
  expiresAt: string | null;
};
export type LinkedSection = Omit<SectionIndex, "headings"> & {
  heading: SectionHeading;
  /** Large sections open in the source rather than displaying a partial quote. */
  content: string | null;
};
const uuid = "[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}";
const sectionPath = new RegExp(
  `^/app/memories/${uuid}#grove-section-v1-(${uuid})$`,
);

export function sectionReference(noteId: string, headingId: string) {
  return `[Linked section](/app/memories/${noteId}#grove-section-v1-${headingId})`;
}

/** Only relative, unversioned workspace note links opt into live resolution. */
export function parseSectionHref(href: string) {
  const heading = sectionPath.exec(href);
  if (!heading) return;
  const note = parseGroveLink(href);
  if (note?.kind === "note")
    return { noteId: note.id, headingId: heading[1].toLowerCase() };
}

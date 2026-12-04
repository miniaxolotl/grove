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
const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const sectionFragment = new RegExp(`^#grove-section-v1-(${uuid})$`, "i");

export function sectionReference(noteId: string, headingId: string) {
  return `[Linked section](/app/memories/${noteId}#grove-section-v1-${headingId})`;
}

/** Only relative, unversioned workspace note links opt into live resolution. */
export function parseSectionHref(href: string) {
  if (!href.startsWith("/app/memories/") || href.includes("?")) return;
  const note = parseGroveLink(href);
  const heading = sectionFragment.exec(href.slice(href.indexOf("#")));
  if (note && heading) return { noteId: note.id, headingId: heading[1] };
}

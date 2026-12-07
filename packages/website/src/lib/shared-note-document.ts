import { noteOutline } from "./note-headings";

export function withoutRepeatedTitle(source: string, title: string) {
  const match = source.match(/^\s*#{1,6}\s+([^\n]*)(?:\n|$)/);
  return match && match[1] === title ? source.slice(match[0].length) : source;
}

/** Derive targets before hiding a repeated title, retaining duplicate suffixes. */
export function sharedNoteDocument(source: string, title: string) {
  const content = withoutRepeatedTitle(source, title);
  const removed = source.length - content.length;
  const targets = noteOutline(source);
  return {
    targets,
    titleAnchor: removed
      ? targets.find((target) => target.from < removed)?.id
      : undefined,
    content,
    headings: targets
      .filter((target) => target.from >= removed)
      .map((target) => ({ ...target, from: target.from - removed })),
  };
}

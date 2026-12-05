"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  sectionReference,
  type LinkedSection,
  type SectionIndex,
} from "@lib/shared/linked-sections";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { memoryTitle } from "@/lib/memory-display";
import { useWorkspaceCache } from "./workspace-cache";
import { InspectorDialog } from "./ui/inspector-dialog";
import { Markdown } from "./markdown";

export function SectionPicker({
  destination,
  apply,
  close,
  onDismissed,
}: {
  destination?: string;
  apply: (markdown: string) => void;
  close: () => void;
  onDismissed: () => void;
}) {
  const cache = useWorkspaceCache();
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [heading, setHeading] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const applyCurrent = useRef(apply);
  useLayoutEffect(() => {
    applyCurrent.current = apply;
  }, [apply]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const query = useDebouncedValue(search.trim());
  const notes = useInfiniteQuery({
    ...cache.notes({ query: query || undefined, limit: 30 }),
    enabled: !source,
  });
  const index = useQuery({
    ...cache.sectionRead<SectionIndex>(source),
    enabled: !!source,
  });
  const section = useQuery({
    ...cache.sectionRead<LinkedSection>(source, heading || undefined),
    enabled: !!heading,
  });
  async function insert() {
    const reviewed = section.data;
    if (!reviewed || !heading || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await section.refetch({ throwOnError: true });
      if (!mounted.current) return;
      if (!result.data)
        throw new Error("Section unavailable. Choose another section.");
      if (result.data.version !== reviewed.version)
        throw new Error("The source changed. Review the section again.");
      applyCurrent.current(sectionReference(source, heading));
      close();
    } catch (err) {
      if (mounted.current)
        setError(
          err instanceof Error ? err.message : "Could not insert the section.",
        );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <InspectorDialog
      title="Link a section"
      close={close}
      onDismissed={onDismissed}
    >
      <div className="link-editor-form">
        {!source ? (
          <>
            <label>
              Find a note
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {notes.isPending ? (
              <p role="status">Finding notes…</p>
            ) : notes.isError ? (
              <button type="button" onClick={() => void notes.refetch()}>
                Retry search
              </button>
            ) : (
              <>
                {!notes.data.pages.some((p) =>
                  p.items.some((n) => n.id !== destination),
                ) && <p>No matching notes.</p>}
                {notes.data.pages
                  .flatMap((p) => p.items)
                  .filter((n) => n.id !== destination)
                  .map((n) => (
                    <button
                      className="text-button text-left"
                      type="button"
                      key={n.id}
                      onClick={() => setSource(n.id)}
                    >
                      {memoryTitle(n)}
                    </button>
                  ))}
                {notes.hasNextPage && (
                  <button
                    type="button"
                    disabled={notes.isFetchingNextPage}
                    onClick={() => void notes.fetchNextPage()}
                  >
                    More notes
                  </button>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                setSource("");
                setHeading("");
                setError("");
              }}
            >
              Choose another note
            </button>
            {index.isPending ? (
              <p role="status">Opening sections…</p>
            ) : index.isError || !index.data ? (
              <p role="status">Source unavailable.</p>
            ) : index.data.headings.length === 0 ? (
              <p>This note has no linkable headings.</p>
            ) : (
              <label>
                Section
                <select
                  disabled={busy}
                  value={heading}
                  onChange={(e) => {
                    setHeading(e.target.value);
                    setError("");
                  }}
                >
                  <option value="">Choose a heading</option>
                  {index.data.headings.map((h, i) => (
                    <option key={h.id} value={h.id}>
                      {i + 1}. {"— ".repeat(h.level - 1)}
                      {h.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {heading &&
              (section.isPending ? (
                <p role="status">Opening section…</p>
              ) : section.isError || !section.data ? (
                <p role="status">Section unavailable.</p>
              ) : (
                <>
                  {section.data.content === null ? (
                    <p>Section too long to preview.</p>
                  ) : (
                    <blockquote className="linked-section-preview">
                      <Markdown headings={[]}>{section.data.content}</Markdown>
                    </blockquote>
                  )}
                  <p>Updates when the source note is saved.</p>
                </>
              ))}
          </>
        )}
        {error && (
          <p className="app-error" role="alert">
            {error}
          </p>
        )}
        <div className="link-editor-actions">
          <button
            className="app-button secondary"
            type="button"
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="app-button"
            type="button"
            disabled={busy || !heading || !section.data || section.isError}
            onClick={() => void insert()}
          >
            Insert section
          </button>
        </div>
      </div>
    </InspectorDialog>
  );
}

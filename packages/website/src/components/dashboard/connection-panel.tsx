"use client";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowLeft, ArrowLeftRight, ChevronRight } from "lucide-react";
import type { Memory } from "@lib/shared/contracts";
import {
  relationshipLabels,
  type ConnectionPage,
  type ConnectionQuery,
  type NoteConnection,
} from "@lib/shared/relationships";
import { errorMessage } from "@/lib/dashboard-api";
import { withoutRepeatedTitle } from "@/lib/shared-note-document";
import { useWorkspaceCache, useWorkspaceApi } from "./workspace-cache";
import { Dialog, useDialogBusy } from "./dialog";
import { IconButton } from "./ui/button";
import { Markdown } from "./markdown";

export function useConnections(
  query: Omit<ConnectionQuery, "limit" | "includeDismissed"> &
    Partial<Pick<ConnectionQuery, "limit" | "includeDismissed">>,
) {
  const cache = useWorkspaceCache();
  const result = useInfiniteQuery(cache.relationships(query));
  const page = useMemo<ConnectionPage | undefined>(
    () =>
      result.data && {
        ...result.data.pages[0],
        items: [
          ...new Map(
            result.data.pages
              .flatMap((page) => page.items)
              .map((item) => [item.id, item]),
          ).values(),
        ],
        nextCursor: result.data.pages.at(-1)?.nextCursor ?? null,
      },
    [result.data],
  );
  return {
    page,
    incomplete: !!result.error || (!!page && page.status !== "ready"),
    error: result.error
      ? errorMessage(result.error, "Related notes are currently unavailable.")
      : "",
    loading: result.isPending || result.isFetching,
    more: () => {
      if (!result.isFetching && result.hasNextPage) void result.fetchNextPage();
    },
    reload: () => {
      if (result.isFetchNextPageError) void result.fetchNextPage();
      else void result.refetch();
    },
  };
}
export function ConnectionStatus({
  state,
  noteOnly = false,
}: {
  state: ReturnType<typeof useConnections>;
  noteOnly?: boolean;
}) {
  const { page, error, loading, reload } = state;
  if (error)
    return (
      <p className="connection-status" role="alert">
        {error}{" "}
        <button className="text-button" onClick={reload}>
          Try again
        </button>
      </p>
    );
  if (!page && loading)
    return (
      <p className="connection-status" role="status">
        {noteOnly ? "Loading linked notes…" : "Loading related content…"}
      </p>
    );
  if (page?.status === "pending")
    return (
      <p className="connection-status" role="status">
        {noteOnly ? "Checking for related notes…" : "Checking related content…"}
      </p>
    );
  if (page?.status === "failed")
    return (
      <p className="connection-status" role="status">
        {noteOnly
          ? "Some linked notes couldn’t be checked."
          : "Some related content couldn’t be checked."}
      </p>
    );
  if (page?.status === "disabled")
    return <p className="connection-status">Related content is unavailable.</p>;
  if (!page?.items.length)
    return (
      <p className="connection-status">
        {noteOnly
          ? "No related notes found."
          : "No related notes or notebooks yet."}
      </p>
    );
  return null;
}
function connectionLabel(item: NoteConnection) {
  return item.level === "note"
    ? relationshipLabels[item.type]
    : item.breadth === "broad"
      ? "Shared context"
      : "Shared thread";
}
export function ConnectionList({
  items,
  endpointId,
  onInspect,
}: {
  items: NoteConnection[];
  endpointId?: string;
  onInspect: (item: NoteConnection) => void;
}) {
  const listId = useId();
  if (!items.length) return null;
  return (
    <ul className="connection-list">
      {items.map((item) => {
        const other = endpointId === item.to.id ? item.from : item.to;
        return (
          <li key={item.id}>
            <button
              type="button"
              className="connection-row"
              aria-label={`Related ${item.level === "note" ? "notes" : "notebooks"}: ${endpointId ? other.title : `${item.from.title} and ${item.to.title}`}`}
              aria-describedby={`${listId}-${item.id}-kind ${listId}-${item.id}-reason`}
              data-focus-key={`connection-${item.id}`}
              onClick={() => onInspect(item)}
            >
              <span className="connection-row-content">
                <span className="connection-row-heading">
                  <span className="connection-row-title">
                    {endpointId
                      ? other.title
                      : `${item.from.title} ↔ ${item.to.title}`}
                  </span>
                  <span
                    className="connection-kind"
                    id={`${listId}-${item.id}-kind`}
                  >
                    {connectionLabel(item)}
                  </span>
                </span>
                <span
                  className="connection-row-reason"
                  id={`${listId}-${item.id}-reason`}
                >
                  {item.reason}
                </span>
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
export function ConnectionPanel({
  level,
  endpointId,
  onInspect,
}: {
  level: "note" | "notebook";
  endpointId: string;
  onInspect?: (item: NoteConnection) => void;
}) {
  const api = useWorkspaceApi();
  const state = useConnections({ level, endpointId, limit: 5 });
  const [selected, setSelected] = useState<NoteConnection>();
  const [retryError, setRetryError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const panel = useRef<HTMLElement>(null);
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="connection-panel"
      aria-label={level === "note" ? "Note connections" : "Connected notebooks"}
      data-private
    >
      {level === "notebook" && <h2>Related notebooks</h2>}
      {retryError && !state.error && state.page?.status === "failed" ? (
        <p className="connection-status" role="alert">
          {retryError}
        </p>
      ) : (
        <ConnectionStatus state={state} noteOnly={level === "note"} />
      )}
      {!state.error && state.page?.status === "failed" && (
        <button
          className="text-button"
          disabled={retrying || state.loading}
          onClick={async () => {
            // The retry button can disappear as soon as refreshed rows arrive.
            panel.current?.focus({ preventScroll: true });
            setRetrying(true);
            setRetryError("");
            try {
              await api(`/relationships/${level}/${endpointId}/retry`, {});
            } catch (e) {
              setRetryError(errorMessage(e));
            } finally {
              setRetrying(false);
            }
          }}
        >
          {retrying ? "Retrying…" : "Retry connections"}
        </button>
      )}
      <ConnectionList
        items={state.page?.items ?? []}
        endpointId={endpointId}
        onInspect={onInspect ?? setSelected}
      />
      {state.page?.nextCursor && (
        <button
          className="text-button"
          disabled={state.loading}
          onClick={() => void state.more()}
        >
          More connections
        </button>
      )}
      {selected && (
        <ConnectionInspector
          connection={selected}
          close={() => setSelected(undefined)}
        />
      )}
    </section>
  );
}
export function LinkedNotesDialog({
  noteId,
  close,
}: {
  noteId: string;
  close: () => void;
}) {
  const [selected, setSelected] = useState<NoteConnection>();
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const previous = useRef<{ row: HTMLElement; scroll: number } | null>(null);
  useLayoutEffect(() => {
    if (selected) back.current?.focus();
    else if (previous.current && list.current) {
      const { row, scroll } = previous.current;
      const target = row.isConnected
        ? row
        : (list.current.querySelector<HTMLElement>(".connection-row") ??
          list.current);
      target.focus({ preventScroll: true });
      const dialog = list.current.closest("dialog");
      if (dialog) dialog.scrollTop = scroll;
      previous.current = null;
    }
  }, [selected]);
  return (
    <Dialog
      title="Linked notes"
      close={close}
      header={(locked) => (
        <div className="linked-notes-heading">
          {selected && (
            <IconButton
              ref={back}
              disabled={locked}
              label="Back to linked notes"
              onClick={() => setSelected(undefined)}
            >
              <ArrowLeft size={17} />
            </IconButton>
          )}
          <h2>Linked notes</h2>
        </div>
      )}
    >
      <div ref={list} tabIndex={-1} hidden={!!selected}>
        <ConnectionPanel
          level="note"
          endpointId={noteId}
          onInspect={(item) => {
            const row = list.current?.querySelector<HTMLElement>(
              `[data-focus-key="connection-${CSS.escape(item.id)}"]`,
            );
            if (row)
              previous.current = {
                row,
                scroll: row.closest("dialog")?.scrollTop ?? 0,
              };
            setSelected(item);
          }}
        />
      </div>
      {selected && <ConnectionDetails connection={selected} />}
    </Dialog>
  );
}
export function ConnectionInspector({
  connection,
  close,
}: {
  connection: NoteConnection;
  close: () => void;
}) {
  return (
    <Dialog
      title={
        connection.level === "note" ? "Related notes" : "Related notebooks"
      }
      close={close}
    >
      <ConnectionDetails connection={connection} />
    </Dialog>
  );
}
function ConnectionDetails({ connection }: { connection: NoteConnection }) {
  const api = useWorkspaceApi();
  const setDialogBusy = useDialogBusy();
  const state = useConnections({
    level: connection.level,
    connectionId: connection.id,
    includeDismissed: true,
  });
  const current = state.error ? undefined : state.page?.items[0];
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDialogBusy(busy);
    return () => setDialogBusy(false);
  }, [busy, setDialogBusy]);
  const [error, setError] = useState("");
  const [comparison, setComparison] = useState<{
    notes: Memory[];
    inline: boolean;
  }>();
  const [showEvidence, setShowEvidence] = useState(false);
  const operations = useRef(new Map<string, string>());
  const reviewButton = useRef<HTMLButtonElement>(null);
  const returnToReview = useRef(false);
  useEffect(() => {
    if (current && returnToReview.current) {
      returnToReview.current = false;
      reviewButton.current?.focus({ preventScroll: true });
    }
  }, [current]);
  async function review(dismissed: boolean) {
    if (!current || busy) return;
    setBusy(true);
    setError("");
    const body = {
      expectedRevision: current.revision,
      expectedReviewVersion: current.reviewVersion,
      dismissed,
    };
    const key = JSON.stringify(body);
    if (!operations.current.has(key))
      operations.current.set(key, crypto.randomUUID());
    try {
      await api(`/relationships/${current.level}/${current.id}/review`, {
        ...body,
        operationId: operations.current.get(key),
      });
      returnToReview.current = true;
    } catch (e) {
      setError(errorMessage(e));
      state.reload();
    } finally {
      setBusy(false);
    }
  }
  async function compare() {
    if (!current || busy) return;
    setBusy(true);
    setError("");
    try {
      const notes = await Promise.all(
        [current.from.id, current.to.id].map((id) =>
          api<Memory>(`/memories/${id}`),
        ),
      );
      if (
        notes.some(
          (n) =>
            n.status !== "active" ||
            current.evidence.some(
              (e) =>
                e.id === n.id &&
                (e.version !== n.version ||
                  n.content.slice(e.start, e.end) !== e.quote),
            ),
        )
      ) {
        state.reload();
        setError(
          "These notes changed. Reopen the connection for current evidence.",
        );
        return;
      }
      setComparison({
        notes,
        inline: window.matchMedia("(width < 1100px)").matches,
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const comparedNotes = current && comparison && (
    <section className="connection-comparison" aria-label="Note comparison">
      {comparison.notes.map((note) => {
        const title =
          note.id === current.from.id ? current.from.title : current.to.title;
        return (
          <section key={note.id}>
            <h3>{title}</h3>
            <Markdown
              headings={[]}
              media={{ noteId: note.id, version: note.version }}
            >
              {withoutRepeatedTitle(note.content, title)}
            </Markdown>
          </section>
        );
      })}
    </section>
  );
  return (
    <div className="connection-inspector" data-private>
      {error && (
        <p role="alert" className="app-error">
          {error}
        </p>
      )}
      {!current ? (
        <>
          {state.page && !state.error ? (
            <p role="status">
              This connection changed or is no longer available.
            </p>
          ) : (
            <ConnectionStatus state={state} />
          )}
        </>
      ) : (
        <>
          <p className="connection-kind">
            {connectionLabel(current)}
            {current.level === "notebook" &&
              (current.coverage.from.examined < current.coverage.from.total ||
                current.coverage.to.examined < current.coverage.to.total) &&
              " · Partial coverage"}
          </p>
          <div className="connection-endpoints">
            <Link
              href={`/app/${current.level === "note" ? "memories" : "projects"}/${current.from.id}`}
            >
              {current.from.title}
            </Link>
            <ArrowLeftRight size={14} aria-label="and" />
            <Link
              href={`/app/${current.level === "note" ? "memories" : "projects"}/${current.to.id}`}
            >
              {current.to.title}
            </Link>
          </div>
          <p className="connection-reason">{current.reason}</p>
          <details
            className="connection-support"
            open={showEvidence}
            onToggle={(event) => setShowEvidence(event.currentTarget.open)}
          >
            <summary>Supporting notes</summary>
            <div className="connection-evidence">
              {(["from", "to"] as const).map((side) => (
                <section key={side}>
                  {current.level === "notebook" && (
                    <>
                      <h3>{current[side].title}</h3>
                      <p className="connection-coverage">
                        {current.coverage[side].examined} of{" "}
                        {current.coverage[side].total} notes checked
                      </p>
                    </>
                  )}
                  {current.evidence
                    .filter((ref) =>
                      current.level === "note"
                        ? ref.id === current[side].id
                        : ref.projectId === current[side].id,
                    )
                    .map((ref) => (
                      <figure key={`${ref.id}:${ref.start}`}>
                        <figcaption>
                          <Link href={`/app/memories/${ref.id}`}>
                            {ref.title}
                          </Link>
                        </figcaption>
                        <blockquote>{ref.quote}</blockquote>
                      </figure>
                    ))}
                </section>
              ))}
            </div>
            {current.level === "notebook" && (
              <p className="connection-coverage">
                Directly filed notes only. Sub-notebooks are checked separately.
                {current.basis === "dependency" && (
                  <>
                    {" "}
                    {current.direction === "left_to_right"
                      ? `${current.from.title} depends on ${current.to.title}.`
                      : current.direction === "right_to_left"
                        ? `${current.to.title} depends on ${current.from.title}.`
                        : "The notes describe a shared dependency."}
                  </>
                )}
              </p>
            )}
          </details>
          <div className="connection-actions connection-review">
            {current.level === "note" && (
              <button
                className="text-button"
                aria-disabled={busy}
                aria-expanded={!!comparison}
                onClick={() => {
                  if (busy) return;
                  if (comparison?.inline) setComparison(undefined);
                  else void compare();
                }}
              >
                {comparison?.inline ? "Hide comparison" : "Compare notes"}
              </button>
            )}
            <button
              className="text-button"
              ref={reviewButton}
              disabled={busy}
              onClick={() => void review(!current.dismissed)}
            >
              {current.dismissed ? "Undo dismissal" : "Dismiss suggestion"}
            </button>
            {current.dismissed && <p role="status">Dismissed.</p>}
          </div>
          {comparison?.inline && comparedNotes}
        </>
      )}
      {comparedNotes && !comparison?.inline && (
        <Dialog
          title="Compare notes"
          close={() => setComparison(undefined)}
          panel
        >
          {comparedNotes}
        </Dialog>
      )}
    </div>
  );
}

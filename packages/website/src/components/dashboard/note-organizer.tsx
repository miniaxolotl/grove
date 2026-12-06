"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  GripVertical,
  RefreshCw,
  RotateCcw,
  Undo2,
} from "lucide-react";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { PenSensor } from "./memory-drag";
import type { Memory } from "@lib/shared/contracts";
import type {
  OrganizeNote,
  NoteOrganization,
} from "@lib/shared/note-organization";
import { DashboardApiError, errorMessage } from "@/lib/dashboard-api";
import { memoryTitle } from "@/lib/memory-display";
import { useWorkspaceCache } from "./workspace-cache";
import { useWorkspaceView } from "./workspace-location";
import { uniquePageNotes } from "./note-list-continuation";
import { Dialog } from "./dialog";
import { Button } from "./ui/button";
import { ActionMenu } from "./ui/action-menu";
import "./note-organizer.css";

type Move = { id: string; input: OrganizeNote; undo: boolean };
function PlacementTarget({
  id,
  edge,
  disabled,
}: {
  id: string;
  edge: "before" | "after";
  disabled: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${edge}-${id}`,
    data: { id, edge },
    disabled,
  });
  return (
    <span
      ref={setNodeRef}
      aria-hidden="true"
      className={`order-target ${edge}`}
      data-over={isOver || undefined}
    />
  );
}

function OrderRow({
  note,
  locked,
  beforeDisabled,
  afterDisabled,
  children,
}: {
  note: Memory;
  locked: boolean;
  beforeDisabled: boolean;
  afterDisabled: boolean;
  children: ReactNode;
}) {
  const title = memoryTitle(note);
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: note.id,
    disabled: locked,
  });
  return (
    <li
      ref={setNodeRef}
      data-ordered-note={note.id}
      data-dragging={isDragging || undefined}
      tabIndex={-1}
    >
      <span>{title}</span>
      <div className="note-order-actions">
        <ActionMenu
          label={`Placement for ${title}`}
          className="placement-menu"
          dragListeners={listeners}
          icon={<GripVertical size={18} />}
        >
          {children}
        </ActionMenu>
      </div>
      <PlacementTarget id={note.id} edge="before" disabled={beforeDisabled} />
      <PlacementTarget id={note.id} edge="after" disabled={afterDisabled} />
    </li>
  );
}
type Undo = {
  note: Memory;
  state: string;
  placement: NoteOrganization["undo"];
};

export function NoteOrganizer({
  projectId,
  name,
  close,
  onSaved,
}: {
  projectId?: string | null;
  name: string;
  close: () => void;
  onSaved: () => void;
}) {
  const cache = useWorkspaceCache();
  const query = useInfiniteQuery({
    // Arrangement is explicitly paged, independent of the library's automatic
    // continuation and filters; no unseen page loads merely because it is open.
    ...cache.notes({ projectId, sort: "custom", status: "active", limit: 50 }),
    staleTime: 0,
  });
  const notes = uniquePageNotes(query.data?.pages);
  const state = query.data?.pages[0]?.orderState;
  const [pending, setPending] = useWorkspaceView<Move | null>(
    `note-order:${projectId === undefined ? "all" : (projectId ?? "unfiled")}:pending`,
    null,
  );
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState("");
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState("");
  const running = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<Memory>();
  useEffect(() => {
    if (!dragged) return;
    // A touch or pen lift need not focus the handle. Let the sensor receive
    // Escape even then, while suppressing the native dialog's close request.
    const cancelDragOnly = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    document.addEventListener("keydown", cancelDragOnly, true);
    return () => document.removeEventListener("keydown", cancelDragOnly, true);
  }, [dragged]);
  const pickupState = useRef<string | undefined>(undefined);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(PenSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 220, tolerance: 8 },
    }),
  );
  const locked =
    busy || !!pending || query.isFetching || query.isError || review || !state;
  async function send(move: Move) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setPending(move);
    setError("");
    setNotice("");
    try {
      const result = await cache.api<NoteOrganization>(
        `/memories/${move.id}/organize`,
        move.input,
      );
      setPending(null);
      const note = notes.find((item) => item.id === move.id);
      setUndo(
        !move.undo && note
          ? { note, state: result.state, placement: result.undo }
          : null,
      );
      setNotice(move.undo ? "Note order restored." : "Note order saved.");
      onSaved();
      await query.refetch();
      requestAnimationFrame(() =>
        (
          list.current?.querySelector<HTMLElement>(
            `[data-ordered-note="${move.id}"]`,
          ) ?? feedback.current
        )?.focus(),
      );
    } catch (cause) {
      if (
        cause instanceof DashboardApiError &&
        [400, 403, 404, 409, 422].includes(cause.status)
      ) {
        setPending(null);
        setUndo(null);
        setReview(true);
        setError(errorMessage(cause));
      } else
        setError(
          "The move is not confirmed. Retry the same move to check its result.",
        );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function place(note: Memory, placement: NoteOrganization["undo"]) {
    if (locked || !state) return;
    setUndo(null);
    void send({
      id: note.id,
      undo: false,
      input: {
        operationId: crypto.randomUUID(),
        expectedVersion: note.version,
        expectedState: state,
        ...(projectId !== undefined ? { projectId } : {}),
        ...placement,
      },
    });
  }
  async function refresh() {
    if (running.current || pending) return;
    setUndo(null);
    const result = await query.refetch();
    if (!result.isError) {
      setReview(false);
      setError("");
      setNotice("Current order loaded. Review it before moving a note.");
    }
  }
  return (
    <Dialog title="Arrange notes" close={close} busy={busy}>
      <p className="note-order-scope">
        All active notes in {name}. Search and filters don’t apply here.
      </p>
      <div
        className="note-order-feedback"
        ref={feedback}
        tabIndex={-1}
        role={error || query.error ? "alert" : "status"}
      >
        {error ||
          (query.error ? errorMessage(query.error) : notice) ||
          (query.isPending
            ? "Loading note order…"
            : notes.length
              ? "Drag a handle or tap it for placement options."
              : "No active notes to arrange here.")}
        {pending && !busy ? (
          <Button variant="secondary" onClick={() => void send(pending)}>
            <RotateCcw size={16} aria-hidden="true" /> Retry same move
          </Button>
        ) : null}
        {!pending &&
        (review || query.isError || (!state && query.isSuccess)) ? (
          <Button
            variant="secondary"
            disabled={busy || query.isFetching}
            onClick={() => void refresh()}
          >
            <RefreshCw size={16} aria-hidden="true" /> Review current order
          </Button>
        ) : null}
        {undo && !pending && !review ? (
          <Button
            variant="secondary"
            disabled={locked}
            onClick={() =>
              void send({
                id: undo.note.id,
                undo: true,
                input: {
                  operationId: crypto.randomUUID(),
                  expectedVersion: undo.note.version,
                  expectedState: undo.state,
                  ...(projectId !== undefined ? { projectId } : {}),
                  ...undo.placement,
                },
              })
            }
          >
            <Undo2 size={16} aria-hidden="true" /> Undo order
          </Button>
        ) : null}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={(args) => {
          const point = args.pointerCoordinates;
          const bounds = list.current?.getBoundingClientRect();
          if (
            !point ||
            !bounds ||
            point.x < bounds.left ||
            point.x > bounds.right ||
            point.y < bounds.top ||
            point.y > bounds.bottom
          )
            return [];
          return pointerWithin(args);
        }}
        onDragStart={({ active }) => {
          pickupState.current = state;
          setDragged(notes.find((note) => note.id === active.id));
        }}
        onDragCancel={({ active }) => {
          setDragged(undefined);
          list.current
            ?.querySelector<HTMLButtonElement>(
              `[data-ordered-note="${CSS.escape(String(active.id))}"] .note-order-actions > button`,
            )
            ?.focus({ preventScroll: true });
        }}
        onDragEnd={({ active, over }) => {
          setDragged(undefined);
          const target = over?.data.current;
          if (!target || pickupState.current !== state || locked) return;
          const source = notes.findIndex((note) => note.id === active.id);
          const anchor = notes.findIndex((note) => note.id === target.id);
          if (source < 0 || anchor < 0 || source === anchor) return;
          const before = target.edge === "before";
          if (source === anchor + (before ? -1 : 1)) return;
          place(
            notes[source],
            before
              ? { beforeId: notes[anchor].id }
              : { afterId: notes[anchor].id },
          );
        }}
      >
        <ol
          className="note-order-list"
          ref={list}
          aria-label={`Custom order for ${name}`}
        >
          {notes.map((note, index) => {
            const title = memoryTitle(note);
            return (
              <OrderRow
                key={note.id}
                note={note}
                locked={locked}
                beforeDisabled={
                  !!dragged &&
                  (dragged.id === note.id ||
                    dragged.id === notes[index - 1]?.id)
                }
                afterDisabled={
                  !!dragged &&
                  (dragged.id === note.id ||
                    dragged.id === notes[index + 1]?.id)
                }
              >
                <button
                  type="button"
                  aria-label={`Move ${title} up`}
                  disabled={locked || index === 0}
                  onClick={() => place(note, { beforeId: notes[index - 1].id })}
                >
                  <ArrowUp size={16} aria-hidden="true" /> Move up
                </button>
                <button
                  type="button"
                  aria-label={`Move ${title} down`}
                  disabled={locked || index === notes.length - 1}
                  onClick={() => place(note, { afterId: notes[index + 1].id })}
                >
                  <ArrowDown size={16} aria-hidden="true" /> Move down
                </button>
                <button
                  type="button"
                  disabled={locked || index === 0}
                  onClick={() => place(note, { beforeId: notes[0].id })}
                >
                  <ArrowUpToLine size={16} aria-hidden="true" /> Move to start
                </button>
                <button
                  type="button"
                  disabled={
                    locked || (!query.hasNextPage && index === notes.length - 1)
                  }
                  onClick={() => place(note, {})}
                >
                  <ArrowDownToLine size={16} aria-hidden="true" /> Move to end
                </button>
              </OrderRow>
            );
          })}
        </ol>
      </DndContext>
      {query.hasNextPage ? (
        <Button
          variant="secondary"
          disabled={busy || !!pending || query.isFetching || review}
          onClick={() => void query.fetchNextPage()}
        >
          <ChevronDown size={16} aria-hidden="true" /> Load more notes
        </Button>
      ) : null}
    </Dialog>
  );
}

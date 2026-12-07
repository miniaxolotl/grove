"use client";

import { useRef } from "react";
import { Archive, ArchiveRestore, FolderInput, Trash2, X } from "lucide-react";
import type { ReactNode } from "react";

/** Selection shares the list's header so checking a note never moves its row. */
export function LibrarySelection({
  count,
  allSelected,
  loadedCount,
  hasMore,
  busy,
  archive,
  onSelectAll,
  onClear,
  onMove,
  onArchive,
  onDelete,
  assistance,
}: {
  count: number;
  allSelected: boolean;
  loadedCount: number;
  hasMore: boolean;
  busy: boolean;
  archive: boolean;
  onSelectAll: (selected: boolean) => void;
  onClear: () => void;
  onMove: () => void;
  onArchive: () => void;
  onDelete: () => void;
  assistance?: ReactNode;
}) {
  const checkbox = useRef<HTMLInputElement>(null);
  const selectLabel =
    loadedCount > 50
      ? "Select first 50 notes"
      : `Select ${loadedCount}${hasMore ? " loaded" : ""} ${loadedCount === 1 ? "note" : "notes"}`;
  function clear() {
    checkbox.current?.focus({ preventScroll: true });
    onClear();
  }
  return (
    <div
      className="library-selection-header"
      data-active={count > 0 || undefined}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          count > 0 &&
          !busy
        ) {
          event.preventDefault();
          event.stopPropagation();
          clear();
        }
      }}
    >
      <label className="select-loaded">
        <input
          ref={(element) => {
            checkbox.current = element;
            if (element) element.indeterminate = count > 0 && !allSelected;
          }}
          type="checkbox"
          disabled={busy || loadedCount === 0}
          checked={allSelected}
          aria-label={selectLabel}
          onChange={(event) => onSelectAll(event.target.checked)}
        />
        <span role="status" aria-live="polite" aria-atomic="true">
          {count > 0 ? `${count} selected` : selectLabel}
        </span>
      </label>
      {count > 0 && (
        <div
          className="selection-toolbar"
          role="group"
          aria-label="Selected notes"
        >
          <button
            type="button"
            disabled={busy}
            onClick={onMove}
            aria-label="Move"
            title="Move selected notes"
          >
            <FolderInput size={16} />
            <span>Move</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onArchive}
            aria-label={archive ? "Restore" : "Archive"}
            title={
              archive ? "Restore selected notes" : "Archive selected notes"
            }
          >
            {archive ? <ArchiveRestore size={16} /> : <Archive size={16} />}
            <span>{archive ? "Restore" : "Archive"}</span>
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={onDelete}
            aria-label="Delete"
            title="Delete selected notes"
          >
            <Trash2 size={16} />
            <span>Delete</span>
          </button>
          {assistance}
          <button
            type="button"
            disabled={busy}
            onClick={clear}
            aria-label="Clear selection"
            title="Clear selection (Esc)"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

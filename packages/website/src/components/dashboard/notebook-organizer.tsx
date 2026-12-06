"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CornerUpLeft,
  FolderInput,
  MoreHorizontal,
} from "lucide-react";
import type { Project } from "@/lib/dashboard-api";
import { useNotebooks, type Placement } from "./notebooks-provider";
import { Dialog } from "./dialog";
import { NotebookTree } from "./notebook-tree";
import { NotebookMove } from "./notebook-move";
import { ActionMenu } from "./ui/action-menu";
import { SearchField } from "./ui/search-field";

export function NotebookOrganizer() {
  const notebooks = useNotebooks();
  if (notebooks.organizing === undefined) return null;
  return <OrganizerContent />;
}

function OrganizerContent() {
  const notebooks = useNotebooks();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const wasChoosing = useRef(false);
  const project = notebooks.projects.find((p) => p.id === notebooks.organizing);
  const choosing = notebooks.choosingDestination && !!project;
  const title = choosing ? "Move notebook" : "Organize notebooks";
  const locked = notebooks.organizationLocked || notebooks.refreshing;
  const term = query.trim().toLocaleLowerCase();
  const matches = notebooks.projects.filter((p) =>
    p.name.toLocaleLowerCase().includes(term),
  ).length;

  function focusSelection() {
    const row = list.current?.querySelector<HTMLButtonElement>(
      "[data-current] .notebook-organizer-choice",
    );
    (row ?? search.current)?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (choosing) {
      if (!wasChoosing.current)
        dialogTitle.current?.focus({ preventScroll: true });
      wasChoosing.current = true;
    } else if (wasChoosing.current && !notebooks.organizationBusy) {
      focusSelection();
      wasChoosing.current = false;
    }
  }, [choosing, notebooks.organizationBusy]);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const reveal = () => {
      const selected = element.querySelector("[data-current]");
      if (!selected) return;
      const row = selected.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      if (row.top < bounds.top) element.scrollTop += row.top - bounds.top;
      else if (row.bottom > bounds.bottom)
        element.scrollTop += row.bottom - bounds.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(element);
    return () => observer.disconnect();
  }, [project?.id, project?.parentId, query, choosing, notebooks.layoutReview]);

  async function place(source: Project, placement: Placement) {
    if (locked) return;
    await notebooks.organize(source, placement);
    // Moving between parents remounts the invoking row.
    if (document.activeElement === document.body) focusSelection();
  }
  return (
    <Dialog
      title={title}
      close={
        choosing
          ? () => notebooks.setChoosingDestination(false)
          : notebooks.closeOrganizer
      }
      busy={notebooks.organizationBusy}
      variant="inspector"
      header={
        <h2 ref={dialogTitle} tabIndex={-1} data-autofocus>
          {title}
        </h2>
      }
    >
      <div className="notebook-organizer">
        {choosing && project ? (
          <NotebookMove
            key={`${project.id}:${notebooks.layoutReview}`}
            project={project}
            focusSearch={false}
            cancel={() => notebooks.setChoosingDestination(false)}
            done={() => notebooks.setChoosingDestination(false)}
          />
        ) : (
          <div className="notebook-organizer-body">
            <SearchField
              inputRef={search}
              label="Find notebook to organize"
              clearActionName="Clear notebook search"
              value={query}
              onChange={setQuery}
              placeholder="Find a notebook…"
              disabled={notebooks.organizationBusy}
            />
            {(notebooks.loading || (term && matches > 0)) && (
              <p className="notebook-organizer-caption" role="status">
                {notebooks.loading
                  ? "Loading notebooks…"
                  : `${matches} ${matches === 1 ? "match" : "matches"}`}
              </p>
            )}
            <div
              ref={list}
              className="notebook-organizer-list"
              role="region"
              aria-label="Notebooks to organize"
            >
              <NotebookTree
                displaySort="custom"
                projects={notebooks.projects}
                query={query}
                defaultExpanded
                draggable={false}
                selectedId={project?.id}
                renderItem={(p, path, siblings, index) => {
                  const parent = path.at(-2);
                  const previous = siblings[index - 1];
                  const next = siblings[index + 1];
                  return (
                    <ActionMenu
                      className="placement-menu"
                      label={`Placement for ${path.map((part) => part.name).join(" / ")}`}
                      description={
                        !term ? `${index + 1} of ${siblings.length}` : undefined
                      }
                      visibleLabel={
                        <>
                          <span>{p.name}</span>
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </>
                      }
                      triggerClassName="notebook-organizer-choice"
                      onOpenChange={(open) => {
                        if (open) notebooks.openOrganizer(p.id);
                      }}
                    >
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => notebooks.openOrganizer(p.id, true)}
                      >
                        <FolderInput size={16} aria-hidden="true" /> Move to…
                      </button>
                      {!term && previous && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            void place(p, {
                              parentId: p.parentId ?? null,
                              beforeId: previous.id,
                            })
                          }
                        >
                          <ArrowUp size={16} aria-hidden="true" /> Move up
                        </button>
                      )}
                      {!term && next && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            void place(p, {
                              parentId: p.parentId ?? null,
                              afterId: next.id,
                            })
                          }
                        >
                          <ArrowDown size={16} aria-hidden="true" /> Move down
                        </button>
                      )}
                      {parent && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() =>
                            void place(p, {
                              parentId: parent.parentId ?? null,
                              afterId: parent.id,
                            })
                          }
                        >
                          <CornerUpLeft size={16} aria-hidden="true" /> Move out
                        </button>
                      )}
                    </ActionMenu>
                  );
                }}
              />
              {!notebooks.loading && !notebooks.error && !matches && (
                <p className="notebook-organizer-empty" role="status">
                  {term
                    ? "No notebooks match your search."
                    : "No notebooks to organize yet."}
                </p>
              )}
            </div>
            {!project && notebooks.organizing && !notebooks.loading && (
              <p role="status">
                Notebook unavailable. Choose another notebook.
              </p>
            )}
            {notebooks.error && (
              <p role="alert">
                {notebooks.error}{" "}
                <button type="button" onClick={notebooks.reload}>
                  Retry notebooks
                </button>
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWorkspaceSearch } from "./workspace-search";
import type { Conversation } from "@lib/shared/conversations";
import { FileText, Upload } from "lucide-react";
import type {
  ImportBatch,
  ImportDestination,
  ImportSuggestionWork,
} from "@lib/shared/document-imports";
import type { Task } from "@lib/shared/jobs";
import { NOTE_CONTENT_MAX } from "@lib/shared/limits";
import { DashboardApiError, errorMessage } from "@/lib/dashboard-api";
import { notebookPath } from "@/lib/notebooks";
import { workspaceKeys } from "@/lib/workspace-cache";
import { useWorkspaceCache } from "./workspace-cache";
import { useNotebooks } from "./notebooks-provider";
import { NotebookSelect } from "./notebook-select";
import { Button } from "./ui/button";
import { DownloadOriginal } from "./ui/download-original";
import { useDialogBusy } from "./dialog";
import "./import-notes.css";

type Draft = ImportBatch["notes"][number];
const active = (task?: Task) =>
  !task || task.status === "pending" || task.status === "running";
const failures: Record<string, string> = {
  document_pdf: "PDF couldn’t be read. Try an unlocked, text-based PDF.",
  document_docx:
    "DOCX couldn’t be read. Try a standard Word document without macros.",
  document_empty: "No readable text. Scanned PDFs need OCR before import.",
  document_encoding: "Save this text file as UTF-8 and try again.",
  document_binary: "This isn’t a plain text file.",
  document_type: "File contents don’t match its type.",
  document_text_limit: "Extracted text exceeds 1 MiB.",
  import_note_limit: "This file would exceed the 500-note batch limit.",
};
const suggestionActive = (work?: ImportSuggestionWork) =>
  !!work &&
  (
    [
      "queued",
      "processing",
      "backoff",
      "recovering",
    ] as ImportSuggestionWork["status"][]
  ).includes(work.status);
const suggestionStatus: Record<ImportSuggestionWork["status"], string> = {
  queued: "Suggestions queued",
  processing: "Checking organization…",
  backoff: "Waiting to try again…",
  recovering: "Recovering interrupted work…",
  uncertain: "Result not confirmed. Choose notebooks manually.",
  completed: "Organization checked",
  failed: "Suggestions stopped. Choose notebooks manually or try again.",
  cancelled: "Suggestions cancelled",
  expired: "Suggestion request expired",
};

function importStatus(preparing: boolean, task?: Task) {
  const name = preparing ? "Preparation" : "Import";
  if (!task) return `Checking ${name.toLowerCase()} status…`;
  if (task.status === "pending") return `${name} queued`;
  if (task.status === "failed")
    return preparing
      ? "Preparation stopped."
      : "Import stopped. Imported notes are kept.";
  if (task.status === "cancelled") return `${name} cancelled`;
  if (task.status === "succeeded") return "Updating import results…";
  const unit = preparing ? "files read" : "notes imported";
  if (task.total)
    return `${task.processed.toLocaleString()} of ${task.total.toLocaleString()} ${unit}`;
  return preparing ? "Reading files…" : "Importing notes…";
}

function Destination({
  value,
  onChange,
  disabled,
}: {
  value: ImportDestination | undefined;
  onChange: (value: ImportDestination) => void;
  disabled?: boolean;
}) {
  const { projects } = useNotebooks();
  const selected =
    value === undefined
      ? "choose"
      : value
        ? "projectId" in value
          ? value.projectId
          : "new"
        : "";
  return (
    <div className="import-destination">
      <NotebookSelect
        projects={projects}
        aria-label="Destination notebook"
        placeholder={
          value === undefined ? "Choose a destination…" : "Notebook unavailable"
        }
        value={selected}
        disabled={disabled}
        leading={[
          { value: "", label: "Unfiled" },
          { value: "new", label: "New notebook…" },
        ]}
        onValueChange={(id) => {
          const project = projects.find((p) => p.id === id);
          if (id !== "new" && id !== "" && !project) return;
          onChange(
            id === "new"
              ? { name: "Imported notes", parentId: null }
              : project
                ? { projectId: project.id, version: project.version ?? 1 }
                : null,
          );
        }}
      />
      {value && "name" in value && (
        <>
          <label>
            Notebook name
            <input
              aria-label="New notebook name"
              maxLength={100}
              value={value.name}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...value, name: event.target.value })
              }
            />
          </label>
          <NotebookSelect
            projects={projects}
            aria-label="Parent notebook"
            value={value.parentId ?? ""}
            leading={[{ value: "", label: "No parent notebook" }]}
            disabled={disabled}
            onValueChange={(parentId) =>
              onChange({ ...value, parentId: parentId || null })
            }
          />
        </>
      )}
    </div>
  );
}

function DraftReview({
  note,
  filename,
  busy,
  save,
  onDirty,
}: {
  note: Draft;
  filename: string;
  busy: boolean;
  save: (note: Draft, edit: Record<string, unknown>) => Promise<void>;
  onDirty: (id: string, dirty: boolean) => void;
}) {
  const { projects } = useNotebooks();
  const [base, setBase] = useState(note);
  const [content, setContent] = useState(note.content);
  const [destination, setDestination] = useState(note.destination);
  if (base !== note) {
    setBase(note);
    if (
      content === base.content &&
      JSON.stringify(destination) === JSON.stringify(base.destination)
    ) {
      setContent(note.content);
      setDestination(note.destination);
    }
  }
  const dirty =
    content !== note.content ||
    JSON.stringify(destination) !== JSON.stringify(note.destination);
  const destinationLabel = useMemo(() => {
    if (!destination) return "Unfiled";
    const id =
      "name" in destination ? destination.parentId : destination.projectId;
    const path = id
      ? notebookPath(projects, id)
          .map((p) => p.name)
          .join(" / ") || "Unavailable"
      : "";
    return "name" in destination
      ? `New notebook: ${path ? `${path} / ` : ""}${destination.name}`
      : `Notebook: ${path}`;
  }, [destination, projects]);
  useEffect(() => {
    onDirty(note.id, dirty);
    return () => onDirty(note.id, false);
  }, [note.id, dirty, onDirty]);
  return (
    <article className="import-draft">
      <label className="import-include">
        <input
          type="checkbox"
          checked={note.included}
          disabled={busy}
          onChange={(event) =>
            void save(note, { included: event.target.checked })
          }
        />
        <span>
          {filename}
          <small>
            Part {note.ordinal + 1}
            {/\.pdf$/i.test(filename) &&
              (note.pageStart === note.pageEnd
                ? ` · Page ${note.pageStart}`
                : ` · Pages ${note.pageStart}–${note.pageEnd}`)}
          </small>
        </span>
      </label>
      <p className="import-small">{destinationLabel}</p>
      <details data-unsaved={dirty || undefined}>
        <summary>Review note and destination</summary>
        <label>
          Note content
          <textarea
            aria-label={`Content from ${filename}`}
            rows={6}
            maxLength={NOTE_CONTENT_MAX}
            value={content}
            disabled={busy}
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
        <p className="import-small">
          {content.length.toLocaleString()} /{" "}
          {NOTE_CONTENT_MAX.toLocaleString()} characters
        </p>
        <Destination
          value={destination}
          onChange={setDestination}
          disabled={busy}
        />
        {note.suggestion && (
          <p className="import-small">Suggested: {note.suggestion}</p>
        )}
        <div className="import-actions">
          <Button
            disabled={
              busy ||
              !dirty ||
              !content.trim() ||
              (!!destination &&
                "name" in destination &&
                !destination.name.trim())
            }
            onClick={() => void save(note, { content, destination })}
          >
            Save reviewed note
          </Button>
          {dirty && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setContent(note.content);
                setDestination(note.destination);
              }}
            >
              Discard edits
            </Button>
          )}
        </div>
      </details>
    </article>
  );
}

export function ImportNotesPanel({
  projectId,
  initialBatchId,
}: {
  projectId?: string;
  initialBatchId?: string;
}) {
  const cache = useWorkspaceCache(),
    { projects, refreshing, error: catalogError, reload } = useNotebooks();
  const workspace = useWorkspaceSearch(),
    router = useRouter();
  const handoff = useRef<{ id: string; expectedVersion: number } | null>(null);
  const [id, setId] = useState(initialBatchId ?? "");
  const [after, setAfter] = useState<string | undefined>();
  const [history, setHistory] = useState<(string | undefined)[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [initialChoice, setInitialChoice] = useState<ImportDestination>();
  const currentNotebook = projects.find((p) => p.id === projectId);
  const initialDestination =
    initialChoice !== undefined
      ? initialChoice
      : currentNotebook
        ? {
            projectId: currentNotebook.id,
            version: currentNotebook.version ?? 1,
          }
        : projectId === undefined
          ? null
          : undefined;
  const [placement, setPlacement] = useState<ImportDestination>();
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const [dirtyNotes, setDirtyNotes] = useState<Set<string>>(() => new Set());
  const dialogBusy = useDialogBusy();
  const editingPlacement = placement !== undefined;
  const dirty = dirtyNotes.size > 0 || editingPlacement;
  const onDirty = useCallback(
    (noteId: string, value: boolean) =>
      setDirtyNotes((current) => {
        if (current.has(noteId) === value) return current;
        const next = new Set(current);
        if (value) next.add(noteId);
        else next.delete(noteId);
        return next;
      }),
    [],
  );
  useEffect(() => {
    dialogBusy(busy || dirty);
    return () => dialogBusy(false);
  }, [dialogBusy, busy, dirty]);
  const chooser = useRef<HTMLInputElement>(null);
  const chooseFiles = useRef<HTMLButtonElement>(null);
  const intro = useRef<HTMLParagraphElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const upload = useRef<{
    id: string;
    destination: ImportDestination;
    files: { id: string; file: File }[];
  } | null>(null);
  const confirm = useRef<{ id: string; expectedVersion: number } | null>(null);
  const suggestion = useRef<{ id: string; expectedVersion: number } | null>(
    null,
  );
  const [localSuggestion, setLocalSuggestion] = useState<{
    batchId: string;
    id: string;
  } | null>(null);
  const completedSuggestion = useRef<string | null>(null);
  const prepareId = useRef(crypto.randomUUID());
  const lastTask = useRef<Task | undefined>(undefined);
  const list = useQuery({
    ...cache.resource<{ id: string; status: string; createdAt: string }[]>(
      "/import-batches",
    ),
    enabled: !id,
  });
  const path = `/import-batches/${id}${after ? `?after=${after}` : ""}`;
  const query = useQuery({
    ...cache.resource<ImportBatch>(path),
    enabled: !!id,
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data &&
      ["preparing", "applying"].includes(q.state.data.status) &&
      (lastTask.current?.id !== q.state.data.taskId ||
        lastTask.current?.status !== "failed")
        ? 1500
        : false,
  });
  const batch = query.data;
  const suggestionId =
    localSuggestion?.batchId === id
      ? localSuggestion.id
      : batch?.suggestionCommandId;
  const suggestionPath = `/import-suggestions/${suggestionId ?? "pending"}`;
  const suggestionWork = useQuery({
    ...cache.resource<ImportSuggestionWork>(suggestionPath),
    enabled: !!suggestionId,
    staleTime: 0,
    refetchInterval: (q) =>
      !q.state.error && (!q.state.data || suggestionActive(q.state.data))
        ? 1500
        : false,
  });
  const refetchBatch = query.refetch;
  useEffect(() => {
    if (
      suggestionWork.data?.status !== "completed" ||
      completedSuggestion.current === suggestionWork.data.id
    )
      return;
    const completed = suggestionWork.data.id;
    completedSuggestion.current = completed;
    setReviewedVersion(undefined);
    void refetchBatch().then(() =>
      setLocalSuggestion((current) =>
        current?.id === completed ? null : current,
      ),
    );
  }, [suggestionWork.data?.id, suggestionWork.data?.status, refetchBatch]);
  const uploadDestination = id ? batch?.initialDestination : initialDestination;
  const canUpload =
    uploadDestination !== undefined &&
    !(
      uploadDestination &&
      "name" in uploadDestination &&
      !uploadDestination.name.trim()
    );
  const task = useQuery({
    ...cache.resource<Task>(`/tasks/${batch?.taskId ?? "pending"}`),
    enabled: !!batch?.taskId,
    refetchInterval: (q) => (active(q.state.data) ? 1500 : false),
    staleTime: 0,
  });
  useEffect(() => {
    lastTask.current = task.data;
  }, [task.data]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!batch?.imported) return;
    void cache.client.invalidateQueries({
      queryKey: [...workspaceKeys.root, "notes"],
    });
    void cache.client.invalidateQueries({
      queryKey: workspaceKeys.resource("/projects"),
    });
    void cache.client.invalidateQueries({
      queryKey: cache.notebookCatalog().queryKey,
    });
  }, [batch?.imported, cache]);
  async function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMessage("");
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function refresh() {
    await query.refetch();
    if (batch?.taskId) await task.refetch();
    setReviewedVersion(undefined);
  }
  async function sendFiles(files: File[]) {
    if (!canUpload || uploadDestination === undefined || inFlight.current)
      return;
    if (
      files.length > 25 ||
      files.some(
        (file) =>
          !file.size ||
          file.size > 3 * 1024 * 1024 ||
          !/\.(md|markdown|txt|pdf|docx)$/i.test(file.name),
      )
    ) {
      setError(
        "Choose up to 25 PDF, DOCX, Markdown or text files, each no larger than 3 MiB.",
      );
      return;
    }
    upload.current = {
      id: id || crypto.randomUUID(),
      destination: uploadDestination,
      files: files.map((file) => ({ id: crypto.randomUUID(), file })),
    };
    await retryUpload();
  }
  async function retryUpload() {
    await run(async () => {
      const pending = upload.current;
      if (!pending) return;
      controller.current = new AbortController();
      const signal = controller.current.signal;
      if (!id) {
        await cache.api("/import-batches", {
          id: pending.id,
          destination: pending.destination,
        });
        setId(pending.id);
      }
      for (let index = 0; index < pending.files.length; index++) {
        const entry = pending.files[index];
        setMessage(
          `Uploading ${index + 1} of ${pending.files.length}: ${entry.file.name}…`,
        );
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await entry.file.arrayBuffer(),
        );
        signal.throwIfAborted();
        const sha256 = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        const response = await fetch(
          `/api/grove/import-batches/${pending.id}/files/${entry.id}`,
          {
            method: "PUT",
            credentials: "same-origin",
            cache: "no-store",
            signal,
            body: entry.file,
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Grove-Filename": encodeURIComponent(entry.file.name),
              "X-Grove-Content-Sha256": sha256,
              "X-Grove-Telemetry": "off",
            },
          },
        );
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new DashboardApiError(
            typeof result.error?.code === "string"
              ? result.error.code
              : "upload_failed",
            typeof result.error?.message === "string"
              ? result.error.message
              : "Upload failed",
            response.status,
          );
      }
      upload.current = null;
      setMessage("Starting preparation…");
      await cache.api(`/import-batches/${pending.id}/prepare`, {
        id: prepareId.current,
      });
      await cache.client.invalidateQueries({
        queryKey: workspaceKeys.resource(`/import-batches/${pending.id}`),
      });
    });
  }
  async function edit(note: Draft, values: Record<string, unknown>) {
    await run(async () => {
      await cache.api(
        `/import-batches/${id}/notes/${note.id}`,
        { expectedVersion: batch!.version, ...values },
        "PATCH",
      );
      await refresh();
    });
  }
  const mutable = batch?.status === "ready";
  const running = batch && ["preparing", "applying"].includes(batch.status);
  const preparing = batch?.status === "preparing";
  const reviewed = !!batch && reviewedVersion === batch.version;
  const read = id ? query : list;
  const feedback =
    message ||
    (running
      ? task.isError
        ? "Couldn’t check progress."
        : importStatus(preparing, task.data)
      : busy
        ? "Updating import…"
        : "");
  const cancelButton = batch &&
    !["complete", "cancelled"].includes(batch.status) && (
      <Button
        variant="secondary"
        disabled={busy || dirty}
        onClick={() =>
          void run(async () => {
            controller.current?.abort();
            setMessage("Cancelling import…");
            await cache.api(`/import-batches/${id}/cancel`, {});
            await refresh();
            upload.current = null;
          })
        }
      >
        {batch.status === "applying" ? "Stop import" : "Cancel import"}
      </Button>
    );
  const returnToEdit = (
    <button
      type="button"
      className="text-button"
      disabled={busy}
      onClick={() => {
        if (editingPlacement) {
          panel.current
            ?.querySelector<HTMLButtonElement>(
              ".import-placement [role=combobox]",
            )
            ?.focus();
          return;
        }
        const review = panel.current?.querySelector<HTMLDetailsElement>(
          "details[data-unsaved]",
        );
        if (!review) return;
        review.open = true;
        review.querySelector("textarea")?.focus();
      }}
    >
      Return to edit
    </button>
  );
  return (
    <div className="import-notes" ref={panel}>
      <div className="import-intro">
        <p ref={intro} tabIndex={-1}>
          Review files before saving notes.
        </p>
        {dirty ? (
          returnToEdit
        ) : busy ? (
          <button type="button" className="text-button" disabled>
            View files &amp; storage
          </button>
        ) : (
          <Link className="text-button" href="/app/settings/files">
            View files &amp; storage
          </Link>
        )}
      </div>
      {(error || read.isError) && (
        <div className="app-error my-0">
          <p role="alert">
            {error ||
              (id
                ? "Couldn’t load this import."
                : "Couldn’t load recent imports.")}
          </p>
          {read.isError && (
            <Button
              variant="secondary"
              className="mt-2"
              disabled={read.isFetching || busy}
              onClick={async (event) => {
                const trigger = event.currentTarget;
                const result = await read.refetch();
                if (
                  result.isSuccess &&
                  (document.activeElement === trigger ||
                    document.activeElement === document.body)
                )
                  (chooseFiles.current?.disabled
                    ? panel.current?.querySelector<HTMLButtonElement>(
                        ".import-placement [role=combobox]",
                      )
                    : (chooseFiles.current ?? intro.current)
                  )?.focus({
                    preventScroll: true,
                  });
              }}
            >
              {read.isFetching ? "Reloading…" : "Reload import"}
            </Button>
          )}
        </div>
      )}
      {!running && feedback && (
        <p className="wrap-anywhere" role="status">
          {feedback}
        </p>
      )}
      {busy && upload.current && (
        <Button variant="secondary" onClick={() => controller.current?.abort()}>
          Stop upload
        </Button>
      )}
      {(!id || batch?.status === "uploading") && (
        <>
          <section className="import-placement" aria-label="Import destination">
            <h3>Import into</h3>
            <p className="import-small">
              You can move individual notes before anything is saved.
            </p>
            <Destination
              value={uploadDestination}
              onChange={(value) => {
                upload.current = null;
                setInitialChoice(value);
              }}
              disabled={busy || !!id}
            />
            {!id && initialDestination === undefined && (
              <>
                <p className="import-small" role="status">
                  {refreshing
                    ? "Loading this notebook. You can choose another destination now."
                    : catalogError
                      ? "Couldn’t load notebooks. Retry or choose another destination."
                      : "This notebook is unavailable. Choose another destination or retry."}
                </p>
                {!refreshing && (
                  <Button variant="secondary" onClick={reload}>
                    Retry notebooks
                  </Button>
                )}
              </>
            )}
          </section>
          <div
            className="import-drop"
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (!busy && canUpload)
                void sendFiles([...event.dataTransfer.files]);
            }}
          >
            <Upload size={22} aria-hidden="true" />
            <p>Drop files here</p>
            <Button
              ref={chooseFiles}
              disabled={busy || !canUpload}
              aria-describedby="import-file-limits"
              onClick={() => chooser.current?.click()}
            >
              Choose files
            </Button>
            <input
              ref={chooser}
              type="file"
              multiple
              accept=".md,.markdown,.txt,.pdf,.docx"
              className="sr-only"
              aria-label="Upload notes and PDFs"
              aria-describedby="import-file-limits"
              tabIndex={-1}
              disabled={busy || !canUpload}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                if (files.length) void sendFiles(files);
                event.target.value = "";
              }}
            />
            <p id="import-file-limits" className="import-small">
              Markdown, text, DOCX and text-based PDFs. Up to 25 files, 3 MiB
              each. Check PDF layout; images and attachments aren’t imported.
            </p>
          </div>
          {upload.current && (
            <Button disabled={busy} onClick={() => void retryUpload()}>
              Retry upload
            </Button>
          )}
          {!id && list.data?.length ? (
            <section aria-label="Recent imports">
              <h3>Recent imports</h3>
              {list.data.map((entry) => (
                <button
                  key={entry.id}
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    upload.current = null;
                    setId(entry.id);
                    setAfter(undefined);
                    setHistory([]);
                  }}
                >
                  {entry.status === "complete"
                    ? "View imported notes"
                    : "Resume import"}{" "}
                  · {new Date(entry.createdAt).toLocaleDateString()}
                </button>
              ))}
            </section>
          ) : null}
        </>
      )}
      {batch && (
        <>
          {batch.status === "ready" &&
            !initialBatchId &&
            batch.files.length > 0 &&
            batch.files.every(
              (file) => file.status === "ready" && !file.originalReady,
            ) && (
              <div className="import-actions">
                <Button
                  variant="secondary"
                  disabled={busy || dirty}
                  onClick={() =>
                    void run(async () => {
                      if (handoff.current?.expectedVersion !== batch.version)
                        handoff.current = {
                          id: crypto.randomUUID(),
                          expectedVersion: batch.version,
                        };
                      const chat = await cache.api<Conversation>(
                        `/import-batches/${id}/conversation`,
                        handoff.current,
                      );
                      workspace?.sessions.set("ask:global", {
                        scope: "all",
                        includePersonal: false,
                        draft: "",
                        conversationId: chat.id,
                        query: "",
                        mode: "answer",
                      });
                      router.push("/app/ask");
                    })
                  }
                >
                  Ask about these documents
                </Button>
                <p className="import-small">
                  Open a private chat without saving notes. You can return to
                  this review.
                </p>
              </div>
            )}
          <ul className="import-files" aria-label="Uploaded files">
            {batch.files.map((file) => (
              <li key={file.id}>
                <FileText size={17} aria-hidden="true" />
                <div>
                  <strong>{file.filename}</strong>
                  <span>
                    {file.error
                      ? (failures[file.error] ??
                        "File couldn’t be read. Try another file.")
                      : file.pages
                        ? /\.pdf$/i.test(file.filename)
                          ? `${file.pages} page${file.pages === 1 ? "" : "s"}`
                          : "Text file"
                        : "Uploaded"}
                  </span>
                  {!!file.emptyPages.length && (
                    <span className="import-warning">
                      No text on pages {file.emptyPages.join(", ")}. Review the
                      remaining text before importing.
                    </span>
                  )}
                  {file.originalReady && (
                    <DownloadOriginal
                      filename={file.filename}
                      href={`/api/grove/import-batches/${id}/files/${file.id}/original`}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
          {batch.status === "uploading" && (
            <Button
              disabled={busy || !batch.files.length || !!upload.current}
              onClick={() =>
                void run(async () => {
                  await cache.api(`/import-batches/${id}/prepare`, {
                    id: prepareId.current,
                  });
                  await refresh();
                  setMessage("");
                })
              }
            >
              Read uploaded files
            </Button>
          )}
          {running && (
            <section className="import-section">
              <p role="status" className="font-medium">
                {feedback}
              </p>
              <p className="import-small">
                Resume from Recent imports.
                {!preparing && " Stopping keeps saved notes."}
              </p>
              {task.isError ? (
                <Button
                  variant="secondary"
                  disabled={task.isFetching}
                  onClick={() => void task.refetch()}
                >
                  Refresh status
                </Button>
              ) : (
                task.data?.status === "failed" && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await cache.api(`/tasks/${batch.taskId}/retry`, {});
                        await refresh();
                      })
                    }
                  >
                    {preparing ? "Retry preparation" : "Retry import"}
                  </Button>
                )
              )}
            </section>
          )}
          {mutable && (
            <>
              <section className="import-placement">
                <h3>Change destination for all notes</h3>
                <Destination
                  value={placement}
                  onChange={(value) => {
                    setPlacement(value);
                    setReviewedVersion(undefined);
                  }}
                  disabled={busy || dirtyNotes.size > 0}
                />
                <div className="import-actions">
                  <Button
                    variant="secondary"
                    disabled={
                      busy ||
                      !editingPlacement ||
                      dirtyNotes.size > 0 ||
                      (!!placement &&
                        "name" in placement &&
                        !placement.name.trim())
                    }
                    onClick={() =>
                      void run(async () => {
                        await cache.api(
                          `/import-batches/${id}/placement`,
                          {
                            expectedVersion: batch.version,
                            destination: placement,
                          },
                          "PATCH",
                        );
                        await refresh();
                        setPlacement(undefined);
                      })
                    }
                  >
                    Use for all notes
                  </Button>
                  {editingPlacement && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setPlacement(undefined)}
                    >
                      Discard destination change
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={
                      busy ||
                      (!suggestionActive(suggestionWork.data) &&
                        (dirty || (!!suggestionId && !suggestionWork.data)))
                    }
                    onClick={() =>
                      void run(async () => {
                        if (suggestionActive(suggestionWork.data)) {
                          await cache.api(
                            `/import-suggestions/${suggestionId}/cancel`,
                            {},
                          );
                          await suggestionWork.refetch();
                          return;
                        }
                        if (
                          suggestion.current?.expectedVersion !== batch.version
                        )
                          suggestion.current = null;
                        suggestion.current ??= {
                          id: crypto.randomUUID(),
                          expectedVersion: batch.version,
                        };
                        setLocalSuggestion({
                          batchId: id,
                          id: suggestion.current.id,
                        });
                        const accepted = await cache.api<ImportSuggestionWork>(
                          `/import-batches/${id}/suggest`,
                          suggestion.current,
                        );
                        cache.client.setQueryData(
                          cache.resource<ImportSuggestionWork>(
                            `/import-suggestions/${accepted.id}`,
                          ).queryKey,
                          accepted,
                        );
                        setLocalSuggestion({ batchId: id, id: accepted.id });
                        suggestion.current = null;
                      })
                    }
                  >
                    {suggestionActive(suggestionWork.data)
                      ? "Stop suggestions"
                      : "Suggest organization"}
                  </Button>
                </div>
                <div
                  className="import-suggestion-status"
                  role="status"
                  aria-live="polite"
                >
                  <span>
                    {suggestionWork.error
                      ? "Suggestion status is unavailable. Your choices are kept."
                      : suggestionId
                        ? suggestionWork.data
                          ? suggestionStatus[suggestionWork.data.status]
                          : "Checking suggestion status…"
                        : ""}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={!suggestionId || suggestionWork.isFetching}
                    onClick={() => void suggestionWork.refetch()}
                  >
                    Check status
                  </Button>
                </div>
                <p className="import-small">
                  Suggestions use your AI allowance.
                </p>
              </section>
              <h3>
                {batch.total} proposed {batch.total === 1 ? "note" : "notes"}
              </h3>
              {batch.notes.map((note) => (
                <DraftReview
                  key={note.id}
                  note={note}
                  filename={
                    batch.files.find((f) => f.id === note.fileId)?.filename ??
                    "Imported note"
                  }
                  busy={busy || editingPlacement}
                  save={edit}
                  onDirty={onDirty}
                />
              ))}
            </>
          )}
          {(batch.status === "complete" || batch.status === "cancelled") && (
            <section
              className="import-section"
              aria-label="Import results"
              aria-live="polite"
            >
              <h3>
                {batch.status === "complete"
                  ? "Import complete"
                  : "Import cancelled"}
              </h3>
              <p>
                {batch.imported} {batch.imported === 1 ? "note" : "notes"}{" "}
                imported.
              </p>
              <ul>
                {batch.notes
                  .filter((n) => n.memoryId)
                  .map((note) => (
                    <li key={note.id}>
                      <Link href={`/app/memories/${note.memoryId}`}>
                        {note.content
                          .split("\n")
                          .find((line) => line.trim())
                          ?.replace(/^#+\s*/, "")
                          .slice(0, 100) ?? "Imported note"}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          )}
          {(!!history.length || batch.next) && (
            <div className="import-actions">
              {!!history.length && (
                <Button
                  variant="secondary"
                  disabled={busy || dirty}
                  onClick={() => {
                    setAfter(history.at(-1));
                    setHistory(history.slice(0, -1));
                  }}
                >
                  Previous notes
                </Button>
              )}
              {batch.next && (
                <Button
                  variant="secondary"
                  disabled={busy || dirty}
                  onClick={() => {
                    setHistory([...history, after]);
                    setAfter(batch.next!);
                  }}
                >
                  Next notes
                </Button>
              )}
            </div>
          )}
          {mutable && (
            <div className="import-confirm">
              <h3>
                {batch.selected} {batch.selected === 1 ? "note" : "notes"}{" "}
                selected · {batch.newNotebooks} new{" "}
                {batch.newNotebooks === 1 ? "notebook" : "notebooks"}
              </h3>
              <p>
                Shared notebooks, including parents, can show imported notes
                right away. Originals stay private.
              </p>
              <p className="import-small">
                Importing again can create duplicates.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) =>
                    setReviewedVersion(
                      event.target.checked ? batch.version : undefined,
                    )
                  }
                  disabled={busy || editingPlacement}
                />
                I’ve reviewed the notes, destinations and sharing.
              </label>
              {dirty && (
                <div>
                  <p role="status">
                    {editingPlacement
                      ? "Apply or discard your destination change before continuing."
                      : "Save or discard your note edits before continuing."}
                  </p>
                  {returnToEdit}
                </div>
              )}
              <div className="import-actions">
                <Button
                  disabled={
                    busy ||
                    dirty ||
                    query.isError ||
                    !reviewed ||
                    !batch.selected
                  }
                  onClick={() =>
                    void run(async () => {
                      if (confirm.current?.expectedVersion !== batch.version)
                        confirm.current = null;
                      setMessage("Submitting import…");
                      confirm.current ??= {
                        id: crypto.randomUUID(),
                        expectedVersion: batch.version,
                      };
                      await cache.api(
                        `/import-batches/${id}/confirm`,
                        confirm.current,
                      );
                      await refresh();
                    })
                  }
                >
                  Confirm import
                </Button>
                {cancelButton}
              </div>
            </div>
          )}
          {!mutable && cancelButton}
        </>
      )}
    </div>
  );
}

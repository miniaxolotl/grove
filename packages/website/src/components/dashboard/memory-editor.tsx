"use client";
import { NOTE_CONTENT_MAX } from "@lib/shared/limits";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from "react";
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  PanelRight,
  Focus,
  Check,
  Save,
  Download,
} from "lucide-react";
import { useRouter } from "next/navigation";
import type { DailyNote, Memory } from "@lib/shared/contracts";
import { sourceEditsBetween } from "@lib/shared/document-edits";
import {
  DashboardApiError,
  errorMessage,
  type Project,
} from "@/lib/dashboard-api";
import { MarkdownEditor } from "./markdown-editor";
import { uploadMedia } from "@/lib/media-upload";
import { useDialogBusy } from "./dialog";
import { Button } from "./ui/button";
import { ActionMenu } from "./ui/action-menu";
import { InspectorDialog } from "./ui/inspector-dialog";
import { isActiveSurface } from "@/lib/workspace-keyboard";
import { RevisionCompare } from "./revision-compare";
import {
  useNoteDrafts,
  useNoteDraftRevision,
  useDraftsInitializing,
  useDraftHeld,
  type NoteValues,
} from "./note-drafts";
import { NoteDeleteDialog } from "./note-delete-dialog";
import { CommandMenuButton } from "./workspace-commands";
import { useNoteExport } from "./note-export";
import { Select } from "./ui/select";
import { NotebookSelect } from "./notebook-select";
import { NotebookBreadcrumbs } from "./notebook-breadcrumbs";
import { NotebookDialog } from "./notebook-dialog";
import { useWorkspaceApi } from "./workspace-cache";
import { useSetCurrentNotebook } from "./notebooks-provider";
import { useWorkspaceCommands } from "./workspace-commands";
import { commandDefinitions, workspaceCommand } from "@/lib/workspace-commands";
import {
  matchesShortcut,
  shortcuts,
  shortcutHint,
} from "@/lib/workspace-shortcuts";

const saveOwners = new WeakMap<Promise<Memory>, object>();

function DraftCheckpointStatus({
  draftKey,
  onExport,
}: {
  draftKey?: string;
  onExport: () => void;
}) {
  const drafts = useNoteDrafts();
  useNoteDraftRevision();
  const id = useId();
  if (!drafts?.enabled) return null;
  const message = drafts.recoveryError
    ? "Device copy unavailable"
    : draftKey && drafts.checkpoints.has(draftKey)
      ? `Device copy ${new Date(drafts.checkpoints.get(draftKey)!).toLocaleTimeString()}`
      : "No device copy yet";
  return (
    <>
      <button
        type="button"
        className="text-button note-device-trigger"
        popoverTarget={id}
        aria-label={
          drafts.recoveryError
            ? "Device issue: draft recovery status"
            : "Device draft recovery status"
        }
        title={message}
      >
        {drafts.recoveryError ? "Device issue" : "Device"}
      </button>
      <span popover="auto" id={id} className="note-device-popover">
        <strong>{message}</strong>
        <span>
          {drafts.recoveryError
            ? "Keep this tab open. Export your unsaved text before closing."
            : "Device copy only. Recent edits may be missing."}
        </span>
        {drafts.recoveryError && (
          <button type="button" className="text-button" onClick={onExport}>
            Export unsaved text…
          </button>
        )}
      </span>
    </>
  );
}

function PropertiesPanel({
  overlay,
  open,
  close,
  children,
}: {
  overlay: boolean;
  open: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const fields = <div className="note-editor-properties">{children}</div>;
  return overlay
    ? open && (
        <InspectorDialog title="Note properties" close={close}>
          {fields}
        </InspectorDialog>
      )
    : fields;
}

export function MemoryEditor(props: ComponentProps<typeof ReadyMemoryEditor>) {
  const initializing = useDraftsInitializing();
  return initializing ? (
    <p role="status" className="settings-loading">
      Checking device draft recovery…
    </p>
  ) : (
    <ReadyMemoryEditor {...props} />
  );
}

function ReadyMemoryEditor({
  memory,
  projects,
  projectId: defaultProject = null,
  initialKind = "fact",
  initialContent = "",
  dailyDate,
  guidance,
  personal = false,
  fullPage = false,
  draftKey,
  initialPreview = false,
  freshness,
  workspace = false,
  toolbar,
  details,
  children,
  onLockChange,
  deleteRequested = false,
  cancelDelete,
  onDeleted,
  done,
  cancel,
}: {
  memory?: Memory;
  projects: Project[];
  projectId?: string | null;
  initialKind?: Memory["kind"];
  initialContent?: string;
  dailyDate?: string;
  guidance?: string;
  personal?: boolean;
  fullPage?: boolean;
  draftKey?: string;
  initialPreview?: boolean;
  freshness?: { checking: boolean; error: boolean; retry: () => void };
  workspace?: boolean;
  toolbar?: (state: {
    locked: boolean;
    content: string;
    onExport: () => void;
    secondary: ReactNode;
  }) => ReactNode;
  details?: ReactNode;
  children?: ReactNode;
  onLockChange?: (locked: boolean) => void;
  deleteRequested?: boolean;
  cancelDelete?: () => void;
  onDeleted?: () => void;
  done: (memory: Memory, view?: { preview: boolean }) => void;
  cancel: () => void;
}) {
  const drafts = useNoteDrafts();
  const noteExport = useNoteExport();
  useLayoutEffect(() => {
    if (draftKey) drafts?.begin(draftKey);
  }, [drafts, draftKey]);
  const root = useRef<HTMLFormElement>(null);
  const notebookId = useId();
  const retentionHelp = useId();
  useLayoutEffect(() => {
    // Carry deferred-shell focus into the compact toolbar when it becomes ready.
    const heading = root.current
      ?.closest("dialog")
      ?.querySelector(".dialog-heading");
    if (
      heading?.contains(document.activeElement) &&
      !heading.getClientRects().length
    )
      root.current
        ?.querySelector<HTMLButtonElement>(".note-back")
        ?.focus({ preventScroll: true });
  }, []);
  const [preview, setPreview] = useState(initialPreview);
  const router = useRouter();
  const api = useWorkspaceApi();
  const [draft] = useState(() =>
    draftKey ? drafts?.get(draftKey) : undefined,
  );
  const [dailyConflictId, setDailyConflictId] = useState(
    draft?.dailyConflictId,
  );
  const [content, setContent] = useState(
    draft?.content ?? memory?.content ?? initialContent,
  );
  const [base, setBase] = useState(draft ? draft.base : memory);
  const [latest, setLatest] = useState<Memory | undefined>(draft?.latest);
  const held = useDraftHeld(base ? `note:${base.id}` : (draftKey ?? ""));
  const [kind, setKind] = useState(draft?.kind ?? memory?.kind ?? initialKind);
  const [retention, setRetention] = useState(
    draft?.retention ??
      String(
        memory
          ? (memory.retentionDays ?? (memory.expiresAt ? 30 : "permanent"))
          : initialKind === "handoff"
            ? 30
            : "permanent",
      ),
  );
  const [autoKind, setAutoKind] = useState(
    draft?.autoKind ?? memory?.autoKind ?? (!memory && !personal),
  );
  const [projectId, setProjectId] = useState(
    draft?.projectId ?? memory?.projectId ?? defaultProject ?? "",
  );
  useSetCurrentNotebook(projectId || null, fullPage);
  const [saving, setSaving] = useState(draft?.saving);
  const [mediaBusy, setMediaBusy] = useState(false);
  const busy = !!saving;
  const [error, setError] = useState(draft?.error ?? "");
  const [unconfirmed, setUnconfirmed] = useState(!!draft?.pending);
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState(false);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const [properties, setProperties] = useState(false);
  const [createNotebook, setCreateNotebook] = useState(false);
  const submitted = useRef<NoteValues | undefined>(draft?.submitted);
  const pageView = fullPage || expanded || workspace;
  const autoSave = fullPage || workspace;
  const setDialogBusy = useDialogBusy();
  const task = useRef(draft?.task ?? memory?.taskId ?? "");
  const pending = useRef<{
    fingerprint: string;
    operationId: string;
    input?: Record<string, unknown>;
  } | null>(draft?.pending ?? null);
  const saveImmediately = useRef(false);
  const editSession = useRef<string | null>(null);
  const dirty = base
    ? content !== base.content ||
      kind !== base.kind ||
      projectId !== (base.projectId ?? "") ||
      autoKind !== (base.autoKind ?? false) ||
      retention !==
        String(base.retentionDays ?? (base.expiresAt ? 30 : "permanent"))
    : content.trim().length > 0 && content !== initialContent;
  const receiveSnapshot = useEffectEvent(() => {
    if (!memory || !base || memory.version <= base.version || saving) return;
    // A revalidation must never silently rebase a retained draft or an uncertain save.
    // A response may be lost after our own commit: retry its original operation first.
    if (pending.current) return;
    if (dirty) {
      setLatest(memory);
      return;
    }
    setBase(memory);
    setContent(memory.content);
    setKind(memory.kind);
    setAutoKind(memory.autoKind ?? false);
    setProjectId(memory.projectId ?? "");
    setRetention(
      String(memory.retentionDays ?? (memory.expiresAt ? 30 : "permanent")),
    );
  });
  useEffect(() => {
    const frame = requestAnimationFrame(() => receiveSnapshot());
    return () => cancelAnimationFrame(frame);
  }, [memory, saving]);
  useLayoutEffect(() => {
    if (!focused) return;
    const element = root.current;
    const origin = focusOrigin.current;
    const navigation = [
      ...document.querySelectorAll<HTMLElement>(".app-sidebar, .app-topbar"),
    ];
    const previous = navigation.map((node) => node.inert);
    navigation.forEach((node) => {
      node.inert = true;
    });
    const active = document.activeElement as HTMLElement | null;
    if (
      !active ||
      !element?.contains(active) ||
      !active.getClientRects().length
    )
      element
        ?.querySelector<HTMLElement>(".editor-focus-toggle")
        ?.focus({ preventScroll: true });
    return () => {
      navigation.forEach((node, index) => {
        node.inert = previous[index];
      });
      requestAnimationFrame(() => {
        if (!element?.isConnected || !isActiveSurface(element)) return;
        const target =
          origin?.isConnected && origin.getClientRects().length
            ? origin
            : (element.querySelector<HTMLElement>(
                ".codemirror-host:not([hidden]) .cm-content",
              ) ??
              element.querySelector<HTMLElement>(
                ".editor-modes [aria-pressed=true]",
              ));
        target?.focus({ preventScroll: true });
      });
    };
  }, [focused]);
  useEffect(() => {
    if (!draftKey || !drafts) return;
    const key =
      draftKey.startsWith("new:") && base ? `note:${base.id}` : draftKey;
    if (key !== draftKey) drafts.delete(draftKey);
    if (dirty || saving || latest)
      drafts.set(key, {
        content,
        base,
        latest,
        kind,
        retention,
        autoKind,
        projectId,
        task: task.current,
        pending: pending.current,
        saving,
        submitted: submitted.current,
        error,
        dailyConflictId,
        dailyDate,
      });
    else drafts.delete(key);
  }, [
    drafts,
    draftKey,
    dirty,
    content,
    base,
    latest,
    kind,
    retention,
    autoKind,
    projectId,
    saving,
    error,
    dailyConflictId,
    dailyDate,
  ]);
  const settleSave = useEffectEvent(
    async (
      request: Promise<Memory>,
      result: PromiseSettledResult<Memory>,
      active: () => boolean,
    ) => {
      try {
        if (result.status === "rejected") throw result.reason;
        const saved = result.value;
        if (active()) setUnconfirmed(false);
        const retained = draftKey ? drafts?.get(draftKey) : undefined;
        if (draftKey && retained?.saving !== request) return;
        const values = active()
          ? { content, kind, retention, autoKind, projectId }
          : retained;
        if (!values) return;
        const operationVersion =
          Number(
            pending.current?.input?.expectedVersion ?? base?.version ?? 0,
          ) + 1;
        if (saved.version > operationVersion) {
          // Idempotent replay can return an agent's later version. A successful
          // retry confirms our operation, not permission to overwrite that edit.
          const message =
            "This note changed after your save. Review the newer version before saving again.";
          if (draftKey && drafts) {
            drafts.set(base ? draftKey : `note:${saved.id}`, {
              ...values,
              base: base ?? saved,
              latest: saved,
              task: task.current,
              pending: null,
              error: message,
            });
            if (!base) drafts.delete(draftKey);
          }
          if (active()) {
            pending.current = null;
            submitted.current = undefined;
            setLatest(saved);
            setError(message);
            if (!base) {
              setBase(saved);
              if (fullPage && draftKey) done(saved, { preview });
            }
          }
          return;
        }
        const sent = submitted.current;
        const next = {
          ...values,
          base: saved,
          kind: values.kind === sent?.kind ? saved.kind : values.kind,
          autoKind:
            values.autoKind === sent?.autoKind
              ? (saved.autoKind ?? false)
              : values.autoKind,
          task: task.current,
          pending: null,
          saving: undefined,
          submitted: undefined,
          error: undefined,
        };
        // Preserve typing that happened during the request, including a first-save
        // route change or navigation away and back before the request completed.
        if (draftKey && drafts) {
          const stillDirty =
            next.content !== saved.content ||
            next.kind !== saved.kind ||
            next.autoKind !== (saved.autoKind ?? false) ||
            next.projectId !== (saved.projectId ?? "") ||
            next.retention !==
              String(
                saved.retentionDays ?? (saved.expiresAt ? 30 : "permanent"),
              );
          if (stillDirty) drafts.set(`note:${saved.id}`, next);
          else drafts.delete(`note:${saved.id}`);
          if (!base) drafts.delete(draftKey);
          // Do not leave a durable uncertain-create checkpoint behind while
          // announcing Saved/routing away. A failed cleanup remains visible in
          // recovery status, but does not turn a confirmed server save into failure.
          await drafts.checkpoint(`note:${saved.id}`).catch(() => {});
          if (!base) await drafts.checkpoint(draftKey).catch(() => {});
        }
        if (!active()) return;
        setBase(saved);
        setKind(next.kind);
        setAutoKind(next.autoKind);
        pending.current = null;
        submitted.current = undefined;
        if (draftKey) noteExport.followSave(draftKey, saved.id);
        done(saved, { preview });
      } catch (e) {
        const retained = draftKey ? drafts?.get(draftKey) : undefined;
        if (retained?.saving === request) retained.error = errorMessage(e);
        if (active()) {
          setError(errorMessage(e));
          setUnconfirmed(
            !!pending.current &&
              (!(e instanceof DashboardApiError) || e.status >= 500),
          );
        }
        if (
          e instanceof DashboardApiError &&
          e.code === "daily_note_exists" &&
          dailyDate
        ) {
          try {
            const existing = await api<DailyNote>(
              `/memories/daily/${dailyDate}`,
            );
            if (existing.state === "saved") {
              const current = draftKey ? drafts?.get(draftKey) : undefined;
              if (current?.saving === request)
                current.dailyConflictId = existing.id;
              if (active()) setDailyConflictId(existing.id);
            }
          } catch {
            // The original draft and error remain visible if lookup fails.
          }
        }
        if (!active()) return;
        if (
          e instanceof DashboardApiError &&
          e.code === "version_conflict" &&
          base
        ) {
          try {
            const current = await api<Memory>(`/memories/${base.id}`);
            if (active()) setLatest(current);
          } catch {
            /* Keep the original draft and error if the latest copy is unavailable. */
          }
        }
      } finally {
        const retained = draftKey ? drafts?.get(draftKey) : undefined;
        if (retained?.saving === request) retained.saving = undefined;
        drafts?.notify();
        if (active()) {
          setSaving(undefined);
          setDialogBusy(false);
        }
      }
    },
  );
  useEffect(() => {
    if (!saving) return;
    let active = true;
    const owner = {};
    saveOwners.set(saving, owner);
    const settle = (result: PromiseSettledResult<Memory>) => {
      const current = saveOwners.get(saving);
      if (current && current !== owner) return;
      return settleSave(saving, result, () => active);
    };
    void saving.then(
      (value) => settle({ status: "fulfilled", value }),
      (reason) => settle({ status: "rejected", reason }),
    );
    return () => {
      active = false;
      if (saveOwners.get(saving) === owner) saveOwners.delete(saving);
    };
  }, [saving]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  const saveDisabled =
    mediaBusy ||
    !!dailyConflictId ||
    busy ||
    !!latest ||
    !content.trim() ||
    content.length > NOTE_CONTENT_MAX ||
    !dirty;
  useEffect(() => {
    onLockChange?.(mediaBusy || busy || dirty || !!latest);
  }, [onLockChange, mediaBusy, busy, dirty, latest]);
  function persist(automatic = false) {
    if (!editSession.current || !automatic)
      editSession.current = crypto.randomUUID();
    if (mediaBusy || dailyConflictId) return;
    // Retrying an uncertain save must use its original payload even if newer
    // local edits are empty or exceed the save limit.
    if (saveDisabled && !(pending.current?.input && !busy && !latest)) return;
    if (!pending.current?.input || submitted.current?.content === content)
      saveImmediately.current = false;
    setDialogBusy(!autoSave);
    setError("");
    if (kind === "handoff" && !task.current)
      task.current = `task-${crypto.randomUUID()}`;
    const input = pending.current?.input ?? {
      ...(base
        ? (() => {
            const edits = sourceEditsBetween(base.content, content);
            return edits.length ? { edits } : {};
          })()
        : { content }),
      kind,
      retentionDays: retention === "permanent" ? null : Number(retention),
      autoKind: kind !== "handoff" && autoKind,
      projectId: projectId || null,
      ...(kind === "handoff"
        ? { taskId: task.current }
        : base
          ? { taskId: null }
          : {}),
      source: base?.source ?? { agent: "website" },
      ...(base
        ? {
            id: base.id,
            expectedVersion: base.version,
            editSession: editSession.current,
            checkpoint: !automatic,
          }
        : {}),
    };
    const fingerprint = JSON.stringify(input);
    if (pending.current?.fingerprint !== fingerprint) {
      pending.current = {
        fingerprint,
        operationId: crypto.randomUUID(),
        input,
      };
      submitted.current = { content, kind, retention, autoKind, projectId };
    }
    const operationId = pending.current.operationId;
    const targetDate = draft?.dailyDate ?? dailyDate;
    const retained = {
      content,
      kind,
      retention,
      autoKind,
      projectId,
      base,
      task: task.current,
      pending: pending.current,
      submitted: submitted.current,
      dailyDate: targetDate,
    };
    if (draftKey) drafts?.set(draftKey, retained);
    const request = (async () => {
      // With device recovery enabled, confirm the exact retry identity on disk
      // before dispatch. Acceptance is not a server save.
      if (draftKey && drafts)
        await drafts.checkpoint(base ? `note:${base.id}` : draftKey, retained);
      return api<Memory>(
        !base && targetDate ? `/memories/daily/${targetDate}` : "/memories",
        { ...input, operationId },
      );
    })();
    setSaving(request);
    if (draftKey) drafts?.set(draftKey, { ...retained, saving: request });
  }
  const autosave = useEffectEvent(() => persist(true));
  const openExport = () =>
    noteExport.open({
      key: draftKey ?? (base ? `note:${base.id}` : "new:compact"),
      snapshot: {
        content,
        unsaved: dirty || busy || !base,
        noteId: base?.id,
        version: base?.version,
      },
    });
  useEffect(() => {
    if (!dirty && !busy) saveImmediately.current = false;
    if (
      !autoSave ||
      saveDisabled ||
      error ||
      held ||
      deleteRequested ||
      mediaBusy
    )
      return;
    if (saveImmediately.current) {
      autosave();
      return;
    }
    const timer = setTimeout(() => autosave(), 450);
    return () => clearTimeout(timer);
  }, [
    autoSave,
    mediaBusy,
    dirty,
    busy,
    saveDisabled,
    error,
    content,
    kind,
    retention,
    autoKind,
    projectId,
    held,
    deleteRequested,
  ]);
  const noteTitle =
    content.match(/^#\s+(.+)/m)?.[1] ||
    content.trim().split("\n")[0].slice(0, 110) ||
    (base ? "Untitled note" : "New note");
  function toggleFocus() {
    if (!focused)
      focusOrigin.current = document.activeElement as HTMLElement | null;
    setFocused(!focused);
  }
  useWorkspaceCommands(
    [
      workspaceCommand("note-export", openExport),
      workspaceCommand("note-mode", () => setPreview(!preview), {
        label: preview ? "Edit note" : "Preview note",
      }),
      {
        ...commandDefinitions["note-save"],
        id: "note-save",
        run: persist,
        disabled: saveDisabled,
        disabledReason: busy
          ? "Saving…"
          : dailyConflictId
            ? "This date already has a saved note"
            : latest
              ? "Review the newer version first"
              : !content.trim()
                ? "Write something first"
                : content.length > NOTE_CONTENT_MAX
                  ? "Over the save limit"
                  : !dirty
                    ? "All changes saved"
                    : undefined,
      },
      {
        ...commandDefinitions["note-focus"],
        id: "note-focus",
        run: toggleFocus,
        label: focused ? "Exit focus mode" : "Focus mode",
      },
      workspaceCommand("note-properties", () => setProperties(!properties), {
        label: properties ? "Hide note properties" : "Show note properties",
      }),
    ],
    root,
    noteTitle,
  );
  const saveStatus = latest
    ? "Newer version · review"
    : busy
      ? "Saving…"
      : dailyConflictId
        ? "Daily note already saved"
        : dirty
          ? error
            ? unconfirmed
              ? "Not confirmed"
              : "Not saved"
            : content.length > NOTE_CONTENT_MAX
              ? "Over save limit"
              : !content.trim()
                ? "Empty draft"
                : autoSave
                  ? "Waiting to save…"
                  : "Unsaved changes"
          : base
            ? freshness?.error
              ? "Refresh failed"
              : freshness?.checking
                ? "Checking…"
                : `Saved${base.status === "archived" ? " · Archived" : ""}`
            : "Start a note";
  const saveButton = (
    <Button
      type="submit"
      disabled={saveDisabled}
      className="note-save-button"
      aria-label={
        busy ? "Saving note" : error && unconfirmed ? "Retry save" : "Save note"
      }
      title={busy ? "Saving…" : `Save note (${shortcutHint(shortcuts.save)})`}
    >
      <Save size={16} aria-hidden="true" />
      {error && unconfirmed && (
        <span className="note-retry-short" aria-hidden="true">
          Retry
        </span>
      )}
      <span>
        {busy ? "Saving…" : error && unconfirmed ? "Retry save" : "Save note"}
      </span>
    </Button>
  );
  const secondary = (
    <>
      <button
        type="button"
        className="note-mobile-menu-item"
        onClick={() => setProperties(!properties)}
      >
        <PanelRight size={16} />{" "}
        {properties ? "Hide note properties" : "Note properties"}
      </button>
      <button
        type="button"
        className="note-mobile-menu-item"
        onClick={toggleFocus}
      >
        <Focus size={16} /> {focused ? "Exit focus mode" : "Focus mode"}
      </button>
      {workspace && !fullPage && !expanded && (
        <button
          type="button"
          className="note-mobile-menu-item"
          onClick={() => setExpanded(true)}
        >
          <Maximize2 size={16} /> Expand editor
        </button>
      )}
      <CommandMenuButton menuItem />
    </>
  );
  return (
    <>
      <form
        ref={root}
        className={`app-form note-editor${pageView ? " note-editor-full" : ""}${workspace && !fullPage && !expanded && !focused ? " note-editor-drawer" : ""}${focused ? " editor-focus" : ""}`}
        onKeyDown={(event) => {
          if (matchesShortcut(event.nativeEvent, shortcuts.save)) {
            event.preventDefault();
            if (!saveDisabled) event.currentTarget.requestSubmit();
          }
          if (
            event.key === "Escape" &&
            focused &&
            !event.defaultPrevented &&
            isActiveSurface(root.current) &&
            !document.querySelector(":popover-open")
          ) {
            event.preventDefault();
            event.stopPropagation();
            setFocused(false);
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (saveDisabled) return;
          persist();
        }}
      >
        <div className="note-editor-bar">
          {pageView ? (
            <>
              <button
                type="button"
                className="app-icon note-back"
                aria-label={
                  expanded
                    ? "Return to compact editor"
                    : workspace && !fullPage
                      ? "Close dialog"
                      : "Back to notes"
                }
                title={expanded ? "Return to compact editor" : "Back to notes"}
                disabled={busy && !autoSave}
                onClick={() => {
                  if (expanded) {
                    setExpanded(false);
                    setFocused(false);
                  } else cancel();
                }}
              >
                <ArrowLeft size={17} />
              </button>
              <div className="note-editor-location">
                <NotebookBreadcrumbs projects={projects} id={projectId} />
                <h1>{noteTitle}</h1>
              </div>
              {autoSave && base && !dirty && !busy && !error ? (
                <span className="note-save-button" aria-hidden="true" />
              ) : (
                saveButton
              )}
              <span className="note-save-feedback">
                <span
                  className="note-save-status"
                  role="status"
                  title={autoSave ? "Saves automatically" : undefined}
                >
                  <Check
                    size={13}
                    aria-hidden="true"
                    style={{
                      visibility:
                        !busy &&
                        !dirty &&
                        base &&
                        !latest &&
                        !freshness?.error &&
                        !freshness?.checking
                          ? "visible"
                          : "hidden",
                    }}
                  />
                  <span title={saveStatus}>{saveStatus}</span>
                </span>
                {freshness?.error && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={freshness.retry}
                    disabled={freshness.checking}
                    aria-label="Retry refreshing note"
                  >
                    Retry
                  </button>
                )}
                <DraftCheckpointStatus
                  draftKey={base ? `note:${base.id}` : draftKey}
                  onExport={openExport}
                />
              </span>
              {toolbar ? (
                toolbar({
                  locked: busy || dirty || !!latest,
                  content,
                  secondary,
                  onExport: openExport,
                })
              ) : (
                <span className="note-editor-actions">
                  <ActionMenu label="Note actions">
                    <button type="button" onClick={openExport}>
                      <Download size={15} />
                      Export…
                    </button>
                    {secondary}
                  </ActionMenu>
                </span>
              )}
              <button
                type="button"
                className="app-icon note-secondary-control"
                aria-label="Note properties"
                title="Note properties"
                aria-expanded={properties}
                onClick={() => setProperties(!properties)}
              >
                <PanelRight size={17} />
              </button>
              <button
                type="button"
                className="app-icon editor-focus-toggle note-secondary-control"
                aria-label={focused ? "Exit focus mode" : "Focus mode"}
                title={focused ? "Exit focus mode" : "Focus mode"}
                aria-pressed={focused}
                onClick={toggleFocus}
              >
                {focused ? <Minimize2 size={17} /> : <Focus size={17} />}
                {focused && <span>Exit focus</span>}
              </button>
              {workspace && !fullPage && !expanded && (
                <button
                  type="button"
                  className="app-icon note-secondary-control"
                  aria-label="Expand editor"
                  title="Expand editor"
                  onClick={() => setExpanded(true)}
                >
                  <Maximize2 size={16} />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className="text-button"
              onClick={() => setExpanded(true)}
            >
              <Maximize2 size={15} /> Expand editor
            </button>
          )}
        </div>
        <fieldset
          disabled={busy && !autoSave}
          className="editor-fields"
          aria-busy={busy}
        >
          {latest && (
            <section
              className="note-conflict"
              aria-label="Review newer version"
            >
              <h2>This note has a newer version.</h2>
              <p>
                Your draft is still here. Compare the two, then choose what to
                keep.
              </p>
              <RevisionCompare
                before={latest.content}
                after={content}
                beforeLabel={`Saved version ${latest.version}`}
                afterLabel="Your draft"
              />
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setBase(latest);
                    setContent(latest.content);
                    setKind(latest.kind);
                    setProjectId(latest.projectId ?? "");
                    setAutoKind(latest.autoKind ?? false);
                    setRetention(
                      String(
                        latest.retentionDays ??
                          (latest.expiresAt ? 30 : "permanent"),
                      ),
                    );
                    task.current = latest.taskId ?? "";
                    setLatest(undefined);
                    setError("");
                    pending.current = null;
                    submitted.current = undefined;
                  }}
                >
                  Use saved version
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setBase(latest);
                    setLatest(undefined);
                    setError("");
                    pending.current = null;
                    submitted.current = undefined;
                  }}
                >
                  Keep my draft to replace it
                </Button>
              </div>
              <p>
                The next save creates a new version. Earlier versions stay in
                History.
              </p>
            </section>
          )}
          {guidance && <p className="editor-guidance">{guidance}</p>}
          <div className="note-editor-workspace">
            <MarkdownEditor
              commentNote={
                base
                  ? {
                      id: base.id,
                      projectId: base.projectId,
                      version: base.version,
                      source: base.content,
                      ready:
                        base.status === "active" &&
                        !dirty &&
                        !busy &&
                        !held &&
                        !latest &&
                        !deleteRequested,
                    }
                  : undefined
              }
              sessionKey={base ? `note:${base.id}` : draftKey}
              speechReady={
                !!base &&
                !dirty &&
                !busy &&
                !held &&
                !latest &&
                !deleteRequested
              }
              media={
                base
                  ? { noteId: base.id, version: base.version, live: true }
                  : undefined
              }
              upload={
                base && !dirty && !busy && !held && !latest && !deleteRequested
                  ? async (file, signal) => {
                      setMediaBusy(true);
                      try {
                        return await uploadMedia(file, base, signal);
                      } finally {
                        setMediaBusy(false);
                      }
                    }
                  : undefined
              }
              noteId={base?.id}
              value={content}
              onChange={(value, immediate) => {
                setContent(value);
                if (immediate) saveImmediately.current = true;
                if (!latest && !dailyConflictId) setError("");
              }}
              disabled={mediaBusy || (busy && !autoSave)}
              fullPage={pageView}
              presentation={
                focused
                  ? "focus"
                  : expanded
                    ? "expanded"
                    : workspace && !fullPage
                      ? "drawer"
                      : "page"
              }
              preview={preview}
              onPreviewChange={setPreview}
              placeholder={
                kind === "handoff"
                  ? "# Task name\n\n## Progress\nWhat’s done so far?\n\n## Next steps\n- [ ] What should happen next?"
                  : "Start writing…"
              }
            >
              {children}
            </MarkdownEditor>
            <PropertiesPanel
              overlay={pageView}
              open={properties}
              close={() => setProperties(false)}
            >
              {!personal && (
                <div className="note-form-notebook">
                  <div className="note-form-field-heading">
                    <label htmlFor={notebookId}>Notebook</label>
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() => setCreateNotebook(true)}
                    >
                      New notebook
                    </button>
                  </div>
                  <NotebookSelect
                    id={notebookId}
                    aria-label="Notebook"
                    showHierarchy
                    value={projectId}
                    onValueChange={setProjectId}
                    projects={projects}
                    disabled={busy}
                  />
                </div>
              )}
              <details className="note-options">
                <summary>Note options</summary>
                <div className="note-form-options">
                  <div className="note-form-setting">
                    <Select
                      label="Note type"
                      disabled={busy}
                      value={kind}
                      onValueChange={(value) => {
                        setKind(value as Memory["kind"]);
                        setAutoKind(false);
                        if (!base && value === "handoff") setRetention("30");
                      }}
                      options={[
                        { value: "fact", label: "Note" },
                        { value: "preference", label: "Preference" },
                        { value: "decision", label: "Decision" },
                        { value: "solution", label: "How-to" },
                        { value: "handoff", label: "Progress note" },
                      ]}
                    />
                    {kind === "handoff" ? (
                      <p>
                        Keep what’s done and what comes next together, for you
                        and your agents.
                      </p>
                    ) : (
                      <label className="note-form-auto-type">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={autoKind}
                          onChange={(e) => setAutoKind(e.target.checked)}
                        />
                        Let Grove choose the note type
                      </label>
                    )}
                  </div>
                  <div className="note-form-setting">
                    <Select
                      label="Keep this note"
                      aria-describedby={retentionHelp}
                      disabled={busy}
                      value={
                        retention === "permanent" ? "permanent" : "ephemeral"
                      }
                      onValueChange={(value) =>
                        setRetention(value === "permanent" ? "permanent" : "30")
                      }
                      options={[
                        { value: "permanent", label: "Until I remove it" },
                        { value: "ephemeral", label: "For a limited time" },
                      ]}
                    />
                    {retention !== "permanent" && (
                      <Select
                        label="Expires after"
                        disabled={busy}
                        value={retention}
                        onValueChange={setRetention}
                        options={[...new Set([1, 7, 30, 90, Number(retention)])]
                          .sort((a, b) => a - b)
                          .map((days) => ({
                            value: String(days),
                            label: `${days} ${days === 1 ? "day" : "days"}`,
                          }))}
                      />
                    )}
                    <p id={retentionHelp}>
                      {retention === "permanent"
                        ? "Yours to keep. Archive or delete it whenever you like."
                        : "When it expires, this note moves out of search. You have 60 days to restore it before it’s deleted."}
                    </p>
                  </div>
                </div>
                {personal && (
                  <p className="text-sm leading-7 text-muted">
                    Saved outside notebooks. You choose which agents can read
                    it.
                  </p>
                )}
              </details>
              {details}
            </PropertiesPanel>
          </div>
          {error && (
            <p role="alert" className="app-error note-save-error">
              {unconfirmed ? "Save not confirmed. Try again." : error}
              {dailyConflictId && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      if (draftKey) drafts?.delete(draftKey);
                      router.push(
                        `/app/memories/${encodeURIComponent(dailyConflictId)}?mode=edit&from=journal`,
                      );
                    }}
                  >
                    Discard draft and open saved note
                  </button>
                </>
              )}
            </p>
          )}
        </fieldset>
        {!pageView && (
          <div className="note-form-footer">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={cancel}
            >
              Cancel
            </Button>
            {saveButton}
          </div>
        )}
      </form>
      {deleteRequested && base && cancelDelete && onDeleted && (
        <NoteDeleteDialog
          memories={[base]}
          close={cancelDelete}
          onDeleted={onDeleted}
          retrySave={persist}
          conflict={!!latest}
        />
      )}
      {createNotebook && (
        <NotebookDialog
          action={{ mode: "create", parentId: projectId || undefined }}
          close={() => setCreateNotebook(false)}
          onSaved={(project) => setProjectId(project.id)}
        />
      )}
    </>
  );
}

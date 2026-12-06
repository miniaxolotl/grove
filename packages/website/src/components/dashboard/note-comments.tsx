"use client";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import {
  Check,
  MessageSquare,
  Pencil,
  RotateCcw,
  Send,
  TextSelect,
  Trash2,
} from "lucide-react";
import {
  captureCommentSelection,
  type PassageRange,
} from "@lib/shared/comment-passages";
import {
  commentLimits,
  commentIndexSchema,
  commentPageSchema,
  type CommentMessage,
  type CommentMutation,
} from "@lib/shared/note-comments";
import { DashboardApiError, errorMessage } from "@/lib/dashboard-api";
import { CommentDrafts } from "@/lib/comment-drafts";
import { useWorkspaceCache } from "./workspace-cache";
import { Button, IconButton } from "./ui/button";
import { InspectorDialog } from "./ui/inspector-dialog";

const setMarks = StateEffect.define<DecorationSet>();
class PassageButton extends WidgetType {
  constructor(
    readonly id: string,
    readonly count: number,
    readonly excerpt: string,
  ) {
    super();
  }
  eq(other: PassageButton) {
    return (
      this.id === other.id &&
      this.count === other.count &&
      this.excerpt === other.excerpt
    );
  }
  toDOM() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "comment-marker";
    button.dataset.thread = this.id;
    button.dataset.focusKey = `comment-${this.id}`;
    button.setAttribute(
      "aria-label",
      `Open ${this.count === 1 ? "comment" : `${this.count} comments`} on ${this.excerpt}`,
    );
    if (this.count > 1) button.dataset.count = String(this.count);
    return button;
  }
}
export const commentMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    for (const effect of tr.effects)
      if (effect.is(setMarks)) return effect.value;
    return tr.docChanged ? Decoration.none : marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function useCommentsRead<T>(
  path: string | null,
  refresh: string,
  parse: (data: unknown) => { success: true; data: T } | { success: false },
) {
  const { api } = useWorkspaceCache();
  const key = JSON.stringify([path, refresh]);
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    void api<unknown>(path, undefined, undefined, request.signal).then(
      (data) => {
        if (request.signal.aborted) return;
        const parsed = parse(data);
        setResult(
          parsed.success
            ? { key, data: parsed.data }
            : { key, error: "Comments couldn’t load." },
        );
      },
      (error) => {
        if (!request.signal.aborted)
          setResult({ key, error: errorMessage(error) });
      },
    );
    return () => request.abort();
  }, [api, key, path, parse]);
  return result?.key === key ? result : undefined;
}

export type CommentLauncher = { add: (range: PassageRange) => void };
type Capture = {
  range: PassageRange;
  version: number;
  source: string;
  excerpt: string;
};
export function NoteComments({
  noteId,
  projectId,
  source,
  version,
  ready,
  editor,
  preview,
  openEditor,
  launcher,
}: {
  noteId: string;
  projectId: string | null;
  source: string;
  version: number;
  ready: boolean;
  editor: EditorView | null;
  preview: boolean;
  openEditor: () => void;
  launcher: Ref<CommentLauncher>;
}) {
  const cache = useWorkspaceCache();
  const [drafts] = useState(() => CommentDrafts.forWorkspace(cache));
  const path = `/memories/${noteId}/comments`;
  const [open, setOpen] = useState(false);
  const [resolved, setResolved] = useState(false);
  const [reviewOrder, setReviewOrder] = useState<string[]>([]);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [newThread, setNewThread] = useState(false);
  const [relink, setRelink] = useState<{ id: string; version: number } | null>(
    null,
  );
  const [editTarget, setEditing] = useState<
    (CommentMessage & { threadId: string; threadVersion: number }) | null
  >(null);
  const [deleteTarget, setConfirm] = useState<{
    id: string;
    threadId: string;
    version: number;
  } | null>(null);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const discussion = useRef<HTMLSelectElement>(null);
  const openTab = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const markerOrigin = useRef<string | null>(null);
  const focusAfterMutation = useRef(false);
  const [messagePage, setMessagePage] = useState({
    thread: "",
    version: 0,
    page: 0,
  });
  const [, redraw] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    const unsubscribe = cache.observePrivacy((change) => {
      if (
        change.terminal ||
        change.ids?.includes(noteId) ||
        change.scopes?.includes(projectId)
      ) {
        close();
        setCapture(null);
        setRelink(null);
        refresh();
      }
    });
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [cache, noteId, projectId]);
  const index = useCommentsRead(
    path,
    `${version}:${tick}`,
    commentIndexSchema.safeParse,
  );
  const group =
    index?.data?.threads.filter((t) => t.resolved === resolved) ?? [];
  const byId = new Map(group.map((t) => [t.id, t]));
  const active =
    reviewOrder.map((id) => byId.get(id)).find(Boolean) ?? group[0];
  const editing =
    editTarget && editTarget.threadId === active?.id ? editTarget : null;
  const confirm =
    deleteTarget?.threadId === active?.id &&
    deleteTarget?.version === active?.version
      ? deleteTarget?.id
      : null;
  const page =
    active &&
    messagePage.thread === active.id &&
    messagePage.version === active.version
      ? messagePage.page
      : 0;
  const messages = useCommentsRead(
    open && active && !newThread
      ? `${path}/${active.id}?page=${page}&version=${active.version}`
      : null,
    `${tick}`,
    commentPageSchema.safeParse,
  );
  useEffect(() => {
    if (open && index?.data && focusAfterMutation.current) {
      focusAfterMutation.current = false;
      (
        discussion.current ??
        openTab.current ??
        document.querySelector<HTMLElement>(".note-comment-panel button")
      )?.focus();
    }
  }, [index, open]);
  const key =
    newThread && capture
      ? `new:${capture.version}:${capture.range.from}:${capture.range.to}`
      : editing
        ? `edit:${editing.id}`
        : (active?.id ?? "");
  const draft = drafts.get(noteId, key);
  const text = draft?.text ?? "";
  const setText = (value: string) => {
    drafts.set(noteId, key, value);
    redraw((n) => n + 1);
  };
  function select(id: string) {
    const order = group
        .filter((t) => Boolean(t.range) === Boolean(byId.get(id)?.range))
        .map((t) => t.id),
      at = order.indexOf(id);
    setReviewOrder(
      at < 0 ? [id] : [...order.slice(at), ...order.slice(0, at).reverse()],
    );
    setNewThread(false);
    setEditing(null);
    setConfirm(null);
    setRelink(null);
    setNotice("");
  }
  function launch(range?: PassageRange) {
    markerOrigin.current = null;
    const selected = range ?? editor?.state.selection.main;
    const document = editor?.state.doc.toString();
    const canCapture =
      selected &&
      selected.from < selected.to &&
      !preview &&
      document === source.replace(/\r\n?/g, "\n");
    setCapture(
      canCapture
        ? {
            range: { from: selected.from, to: selected.to },
            source,
            version,
            excerpt: document!.slice(
              selected.from,
              Math.min(selected.to, selected.from + 180),
            ),
          }
        : null,
    );
    setNewThread(Boolean(canCapture && !relink));
    if (!relink) setResolved(false);
    setEditing(null);
    setConfirm(null);
    setNotice("");
    setOpen(true);
    refresh();
  }
  useImperativeHandle(launcher, () => ({ add: launch }));
  function close() {
    setOpen(false);
    setConfirm(null);
    setEditing(null);
  }
  function editorRange(range: PassageRange) {
    const offset = (n: number) =>
      source.slice(0, n).replace(/\r\n?/g, "\n").length;
    return { from: offset(range.from), to: offset(range.to) };
  }
  useEffect(() => {
    if (!editor) return;
    const threads =
      index?.data?.noteVersion === version && ready ? index.data.threads : [];
    const buttons = new Map<number, typeof threads>();
    const marks = threads.flatMap((t) => {
      if (!t.range || t.resolved) return [];
      const from = source.slice(0, t.range.from).replace(/\r\n?/g, "\n").length;
      const to = source.slice(0, t.range.to).replace(/\r\n?/g, "\n").length;
      if (to > editor.state.doc.length) return [];
      const at = buttons.get(to) ?? [];
      at.push(t);
      buttons.set(to, at);
      return [Decoration.mark({ class: "cm-comment-passage" }).range(from, to)];
    });
    for (const [at, items] of buttons)
      marks.push(
        Decoration.widget({
          widget: new PassageButton(
            items[0].id,
            items.length,
            items[0].excerpt,
          ),
          side: 1,
        }).range(at),
      );
    const clicked = (event: MouseEvent) => {
      const id =
        event.target instanceof HTMLElement &&
        event.target.closest<HTMLElement>(".comment-marker")?.dataset.thread;
      if (id) {
        markerOrigin.current = id;
        setResolved(false);
        setReviewOrder([id]);
        setEditing(null);
        setConfirm(null);
        setNewThread(false);
        setRelink(null);
        setNotice("");
        setOpen(true);
        refresh();
      }
    };
    editor.dom.addEventListener("click", clicked);
    editor.dispatch({ effects: setMarks.of(Decoration.set(marks, true)) });
    return () => {
      editor.dom.removeEventListener("click", clicked);
      if (editor.dom.isConnected)
        editor.dispatch({ effects: setMarks.of(Decoration.none) });
    };
  }, [editor, index, ready, source, version]);
  const retryable = (error: unknown) =>
    !(error instanceof DashboardApiError) || error.status >= 500;
  async function post(input: CommentMutation, draftKey = key) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    drafts.set(
      noteId,
      draftKey,
      drafts.get(noteId, draftKey)?.text ?? "",
      input,
    );
    try {
      const { threadId } = await cache.api<{ threadId: string }>(path, input);
      drafts.settle(noteId, draftKey, input, true);
      if (input.action === "create") {
        setResolved(false);
        select(threadId);
      }
      if (input.action === "resolve" || input.action === "delete") {
        focusAfterMutation.current = true;
        select(input.threadId);
      }
      if (input.action === "reattach") setRelink(null);
      setConfirm(null);
      setEditing(null);
      refresh();
    } catch (error) {
      if (!retryable(error)) {
        drafts.settle(noteId, draftKey, input, false);
        refresh();
      }
      if (!retryable(error)) setNotice(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const target =
    active &&
    (() => ({
      operationId: crypto.randomUUID(),
      threadId: active.id,
      threadVersion: active.version,
    }));
  async function attach() {
    if (
      !capture ||
      !ready ||
      source !== capture.source ||
      version !== capture.version
    ) {
      setNotice("Select the passage again.");
      return;
    }
    const selection = await captureCommentSelection(source, capture.range);
    if (!selection) return;
    const passage = { selection, noteVersion: version };
    if (relink && target && active?.id === relink.id)
      await post({
        ...target(),
        threadVersion: relink.version,
        ...passage,
        action: "reattach",
      });
    else if (newThread)
      await post({
        action: "create",
        operationId: crypto.randomUUID(),
        ...passage,
        body: text,
      });
  }
  const pending = draft?.pending;
  const recovery = pending && !busy && (
    <div className="comment-recovery">
      <p role="alert">
        {pending.action === "reply"
          ? "Reply not confirmed."
          : "Change not confirmed."}
      </p>
      <button type="button" onClick={() => void post(pending)}>
        {pending.action === "reply" ? "Retry reply" : "Retry change"}
      </button>
    </div>
  );
  const editable = ready && !busy && !pending;
  return (
    <>
      <IconButton
        ref={toggle}
        className="editor-comment-toggle"
        label="Comments"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => launch()}
      >
        <MessageSquare size={17} />
      </IconButton>
      {open && (
        <InspectorDialog
          title="Comments"
          close={close}
          onDismissed={() => {
            const marker =
              markerOrigin.current &&
              editor?.dom.querySelector<HTMLElement>(
                `[data-focus-key="comment-${CSS.escape(markerOrigin.current)}"]`,
              );
            if (marker) marker.focus({ preventScroll: true });
            else if (
              !document.activeElement ||
              document.activeElement === document.body
            )
              toggle.current?.focus({ preventScroll: true });
          }}
        >
          <div className="note-comment-panel">
            {notice && <p role="alert">{notice}</p>}
            {index?.error ? (
              <p role="alert">
                {index.error}{" "}
                <button type="button" onClick={refresh}>
                  Retry comments
                </button>
              </p>
            ) : !index?.data ? (
              <p role="status">Loading comments…</p>
            ) : (
              <>
                {!newThread &&
                  (resolved || index.data.threads.some((t) => t.resolved)) && (
                    <nav
                      className="segmented-control"
                      aria-label="Comment status"
                    >
                      {[false, true].map((value) => (
                        <button
                          type="button"
                          key={String(value)}
                          ref={value ? undefined : openTab}
                          aria-pressed={!newThread && value === resolved}
                          onClick={() => {
                            setResolved(value);
                            select("");
                            setRelink(null);
                          }}
                        >
                          {value ? "Resolved" : "Open"}
                        </button>
                      ))}
                    </nav>
                  )}
                {relink && capture && active?.id === relink.id ? (
                  <>
                    <blockquote>{active.excerpt}</blockquote>
                    <blockquote>{capture.excerpt}</blockquote>
                    <Button disabled={!editable} onClick={() => void attach()}>
                      Attach here
                    </Button>
                    <button type="button" onClick={() => setRelink(null)}>
                      Cancel
                    </button>
                  </>
                ) : newThread ? (
                  <>
                    <blockquote>{capture?.excerpt}</blockquote>
                    <label>
                      Comment
                      <textarea
                        maxLength={commentLimits.characters}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                      />
                    </label>
                    <Button
                      disabled={
                        !editable ||
                        !text.trim() ||
                        source !== capture?.source ||
                        version !== capture?.version
                      }
                      onClick={() => void attach()}
                    >
                      <Send size={15} aria-hidden="true" />
                      Add comment
                    </Button>
                  </>
                ) : (
                  <>
                    {group.length > 1 && (
                      <label>
                        Discussion
                        <select
                          ref={discussion}
                          value={active?.id}
                          onChange={(e) => select(e.target.value)}
                        >
                          {group
                            .filter((t) => t.range)
                            .map((t, i) => (
                              <option key={t.id} value={t.id}>
                                {i + 1}. {t.opening || t.excerpt}
                              </option>
                            ))}
                          {group.some((t) => !t.range) && (
                            <optgroup label="Passage changed">
                              {group
                                .filter((t) => !t.range)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.opening || t.excerpt}
                                  </option>
                                ))}
                            </optgroup>
                          )}
                        </select>
                      </label>
                    )}
                    {!group.length && (
                      <p>
                        {resolved ? "No resolved comments" : "No open comments"}
                      </p>
                    )}
                    {active && target && (
                      <>
                        <div className="comment-anchor">
                          <span>Passage</span>
                          <blockquote>{active.excerpt}</blockquote>
                          {active.range ? (
                            <button
                              type="button"
                              disabled={
                                !ready || index.data.noteVersion !== version
                              }
                              onClick={() => {
                                if (editor && active.range) {
                                  const { from, to } = editorRange(
                                    active.range,
                                  );
                                  close();
                                  if (preview) openEditor();
                                  requestAnimationFrame(() => {
                                    if (
                                      editor.dom.isConnected &&
                                      editor.state.doc.toString() ===
                                        source.replace(/\r\n?/g, "\n")
                                    ) {
                                      editor.dispatch({
                                        selection: { anchor: from, head: to },
                                        scrollIntoView: true,
                                      });
                                      editor.focus();
                                    }
                                  });
                                }
                              }}
                            >
                              <TextSelect size={15} aria-hidden="true" />
                              {preview ? "Open in editor" : "Go to passage"}
                            </button>
                          ) : (
                            <>
                              <strong>Passage changed</strong>
                              <button
                                type="button"
                                disabled={preview || !editable}
                                onClick={() => {
                                  setRelink({
                                    id: active.id,
                                    version: active.version,
                                  });
                                  close();
                                }}
                              >
                                Choose new passage
                              </button>
                            </>
                          )}
                        </div>
                        {messages?.error ? (
                          <p role="alert">
                            {messages.error}{" "}
                            <button type="button" onClick={refresh}>
                              Retry comments
                            </button>
                          </p>
                        ) : messages?.data ? (
                          <>
                            <ol>
                              {messages.data.messages.map((m) => (
                                <li key={m.id}>
                                  <p>{m.body}</p>
                                  <button
                                    type="button"
                                    disabled={!editable}
                                    aria-label={`Edit ${m.root ? "comment" : "reply"}`}
                                    onClick={() => {
                                      if (!drafts.get(noteId, `edit:${m.id}`))
                                        drafts.set(
                                          noteId,
                                          `edit:${m.id}`,
                                          m.body,
                                        );
                                      setEditing({
                                        ...m,
                                        threadId: active.id,
                                        threadVersion: active.version,
                                      });
                                    }}
                                  >
                                    <Pencil size={15} aria-hidden="true" />
                                    Edit
                                  </button>
                                  {!m.root && (
                                    <button
                                      type="button"
                                      disabled={!editable}
                                      onClick={() =>
                                        setConfirm({
                                          id: m.id,
                                          threadId: active.id,
                                          version: active.version,
                                        })
                                      }
                                    >
                                      <Trash2 size={15} aria-hidden="true" />
                                      Delete reply
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ol>
                            {(page > 0 || messages.data.hasMore) && (
                              <nav aria-label="Discussion messages">
                                <button
                                  type="button"
                                  disabled={!page}
                                  onClick={() =>
                                    setMessagePage({
                                      thread: active.id,
                                      version: active.version,
                                      page: page - 1,
                                    })
                                  }
                                >
                                  Earlier messages
                                </button>
                                <button
                                  type="button"
                                  disabled={!messages.data.hasMore}
                                  onClick={() =>
                                    setMessagePage({
                                      thread: active.id,
                                      version: active.version,
                                      page: page + 1,
                                    })
                                  }
                                >
                                  Later messages
                                </button>
                              </nav>
                            )}
                          </>
                        ) : (
                          <p role="status">Loading discussion…</p>
                        )}
                        {(editing || !resolved) && (
                          <>
                            <label>
                              {editing ? "Edit message" : "Reply"}
                              <textarea
                                maxLength={commentLimits.characters}
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                              />
                            </label>
                            <Button
                              disabled={!editable || !text.trim()}
                              onClick={() =>
                                void post(
                                  editing
                                    ? {
                                        ...target(),
                                        action: "edit",
                                        threadVersion: editing.threadVersion,
                                        messageId: editing.id,
                                        body: text,
                                      }
                                    : {
                                        ...target(),
                                        action: "reply",
                                        body: text,
                                      },
                                )
                              }
                            >
                              {editing ? (
                                <Check size={15} aria-hidden="true" />
                              ) : (
                                <Send size={15} aria-hidden="true" />
                              )}
                              {busy && pending?.action === "reply"
                                ? "Posting…"
                                : editing
                                  ? "Save changes"
                                  : "Post reply"}
                            </Button>
                            {pending?.action === "reply" && recovery}
                            {text && !pending && (
                              <button
                                type="button"
                                onClick={() => {
                                  setText("");
                                  setEditing(null);
                                }}
                              >
                                Discard draft
                              </button>
                            )}
                          </>
                        )}
                        <nav aria-label="Manage discussion">
                          <button
                            type="button"
                            disabled={!editable}
                            onClick={() =>
                              void post({
                                ...target(),
                                action: "resolve",
                                resolved: !resolved,
                              })
                            }
                          >
                            {resolved ? (
                              <RotateCcw size={15} aria-hidden="true" />
                            ) : (
                              <Check size={15} aria-hidden="true" />
                            )}
                            {resolved ? "Reopen" : "Resolve"}
                          </button>
                          <button
                            type="button"
                            disabled={!editable}
                            onClick={() =>
                              setConfirm({
                                id: active.id,
                                threadId: active.id,
                                version: active.version,
                              })
                            }
                          >
                            <Trash2 size={15} aria-hidden="true" />
                            Delete discussion
                          </button>
                        </nav>
                        {confirm && (
                          <div>
                            <p>
                              {confirm === active.id
                                ? "Delete this discussion and its replies?"
                                : "Delete this reply?"}
                            </p>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() =>
                                void post(
                                  confirm === active.id
                                    ? { ...target(), action: "delete" }
                                    : {
                                        ...target(),
                                        action: "delete-reply",
                                        messageId: confirm,
                                      },
                                )
                              }
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirm(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </>
                    )}
                    {!group.length && !resolved && (
                      <p>Select text in Write or Markdown to add a comment.</p>
                    )}
                  </>
                )}
                {(pending?.action !== "reply" || resolved) && recovery}
                {!ready && <p>Save the note before changing comments.</p>}
              </>
            )}
          </div>
        </InspectorDialog>
      )}
      {relink && !open && (
        <span role="status">Select a new passage, then open Comments.</span>
      )}
    </>
  );
}

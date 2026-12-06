"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  List,
  LogIn,
  MessageSquare,
  Pencil,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  Send,
  TextSelect,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { PublicShare } from "@lib/shared/sharing";
import {
  discussionResult,
  type DiscussionAction,
  type DiscussionResult,
} from "@lib/shared/shared-discussions";
import { hashSource } from "@lib/shared/source-hash";
import type { PassageRange } from "@lib/shared/comment-passages";
import { commentLimits } from "@lib/shared/note-comments";
import { fitOverlayViewport } from "../dashboard/ui/overlay-focus";

type Note = NonNullable<PublicShare["note"]>;
type Write = Exclude<DiscussionAction, { action: "read" }>;
type Draft = { body: string; pending?: Write; version?: number };
type ReaderComments = {
  open: (ids?: string[], trigger?: HTMLElement) => void;
  expanded: boolean;
};
const Context = createContext<ReaderComments | null>(null);
const noThreads: DiscussionResult["threads"] = [];
const Threads = createContext(noThreads);
const ActiveThread = createContext<string | null>(null);

export function CommentsButton() {
  const comments = useContext(Context);
  return (
    comments && (
      <button
        className="reader-comments-toggle"
        aria-haspopup="dialog"
        aria-expanded={comments.expanded}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => comments.open(undefined, e.currentTarget)}
      >
        <MessageSquare size={15} />
        Comments
      </button>
    )
  );
}

function PassageCue({ ending }: { ending: DiscussionResult["threads"] }) {
  const comments = useContext(Context);
  return (
    <button
      className="shared-mark-button"
      aria-label={`Open ${ending.length === 1 ? "comment" : `${ending.length} comments`} on ${ending[0].excerpt}`}
      onClick={(e) =>
        comments?.open(
          ending.map((t) => t.id),
          e.currentTarget,
        )
      }
    >
      <MessageSquare size={13} />
    </button>
  );
}
/** Wrap only text whose raw Markdown offsets matched the renderer exactly. */
export function usePassageText(offset: number) {
  const discussions = useContext(Threads);
  const active = useContext(ActiveThread);
  return useCallback(
    (value: string, start: number, linked: boolean) => {
      const from = offset + start,
        to = from + value.length;
      const threads = discussions.filter(
        (t) => !t.resolved && t.range && t.range.from < to && t.range.to > from,
      );
      const ends = new Set([from, to]);
      for (const t of threads) {
        ends.add(Math.max(from, t.range!.from));
        ends.add(Math.min(to, t.range!.to));
      }
      const cuts = [...ends].sort((a, b) => a - b);
      return cuts.slice(0, -1).map((left, i) => {
        const right = cuts[i + 1];
        const marked = threads.filter(
          (t) => t.range!.from <= left && t.range!.to >= right,
        );
        const ending = marked.filter((t) => t.range!.to === right);
        return (
          <span key={left}>
            <span
              data-saved-from={left}
              data-active={marked.some((t) => t.id === active) || undefined}
              className={marked.length ? "shared-comment-passage" : undefined}
            >
              {value.slice(left - from, right - from)}
            </span>
            {!linked && ending.length > 0 && <PassageCue ending={ending} />}
          </span>
        );
      });
    },
    [discussions, offset],
  );
}

function selectedPassage(article: Element | null): PassageRange | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const endpoint = (node: Node, offset: number) => {
    const span = node.parentElement;
    return node.nodeType === Node.TEXT_NODE &&
      span?.dataset.savedFrom !== undefined &&
      article?.contains(span)
      ? Number(span.dataset.savedFrom) + offset
      : null;
  };
  const from = endpoint(range.startContainer, range.startOffset),
    to = endpoint(range.endContainer, range.endOffset);
  return from !== null && to !== null && from < to ? { from, to } : null;
}

function goToPassage(article: HTMLElement, range: PassageRange) {
  const selection = document.createRange();
  let start: HTMLElement | undefined,
    end = false;
  for (const span of article.querySelectorAll<HTMLElement>(
    "[data-saved-from]",
  )) {
    const node = span.firstChild;
    if (node?.nodeType !== Node.TEXT_NODE) continue;
    const left = Number(span.dataset.savedFrom),
      right = left + (node.textContent?.length ?? 0);
    if (range.from >= left && range.from < right) {
      start = span;
      selection.setStart(node, range.from - left);
    }
    if (range.to > left && range.to <= right) {
      selection.setEnd(node, range.to - left);
      end = true;
    }
  }
  if (!start || !end) return;
  start.tabIndex = -1;
  start.focus({ preventScroll: true });
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(selection);
  start.scrollIntoView({ block: "center" });
}

type ScopeProps = {
  token: string;
  children: ReactNode;
  accessChanged: () => void;
};
export function ReaderDiscussionScope({
  note,
  ...props
}: ScopeProps & { note: Note | null }) {
  return note?.discussion ? (
    <DiscussionScope note={note} {...props} />
  ) : (
    props.children
  );
}

function DiscussionScope({
  note,
  token,
  children,
  accessChanged,
}: ScopeProps & { note: Note }) {
  const [data, setData] = useState<DiscussionResult | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [choice, setChoice] = useState<string[] | "all" | null>(null);
  const [composing, setComposing] = useState(false);
  const [capture, setCapture] = useState<PassageRange | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Write | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(false);
  const [posting, setPosting] = useState(false);
  const lock = useRef(false);
  const session = useRef<string | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const lastRead = useRef<{ threadId?: string; page: number }>({ page: 0 });
  const article = () => document.getElementById("shared-article");
  const active = data?.threads.find((t) => t.id === data.threadId);
  const key = composing
    ? `new:${capture?.from ?? ""}:${capture?.to ?? ""}`
    : editing
      ? `edit:${editing}`
      : (active?.id ?? "");
  const draft = drafts[key] ?? { body: "" };
  const canPost = data?.permission === "comment" && data.signedIn;
  const allowed =
    !!(canPost || data?.owner) &&
    !loading &&
    !posting &&
    !error &&
    !draft.pending;
  const list = Array.isArray(choice)
    ? data?.threads.filter((t) => choice.includes(t.id))
    : data?.threads;
  function resetIdentity() {
    setDrafts({});
    setEditing(null);
    setConfirm(null);
    setName("");
    setComposing(false);
  }
  function accept(result: DiscussionResult) {
    if (
      session.current !== result.session ||
      (data?.permission === "comment" && result.permission !== "comment")
    )
      resetIdentity();
    if (
      editing &&
      !result.messages.some(
        (m) => m.id === editing && m.mine && m.body !== null,
      )
    )
      setEditing(null);
    if (
      confirm &&
      "threadId" in confirm &&
      !result.threads.some(
        (t) => t.id === confirm.threadId && t.version === confirm.version,
      )
    )
      setConfirm(null);
    session.current = result.session;
    if (result.noteVersion !== note.discussion?.version) {
      accessChanged();
      return;
    }
    setReload(false);
    setData(result);
    lastRead.current = {
      threadId: result.threadId ?? undefined,
      page: result.page,
    };
  }
  async function send(
    action: DiscussionAction,
    signed: boolean,
    signal: AbortSignal,
  ): Promise<DiscussionResult> {
    signal = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
    if (signed) {
      const response = await fetch("/api/grove/shared-discussions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Grove-Telemetry": "off",
        },
        cache: "no-store",
        signal,
        body: JSON.stringify({
          noteId: note.id,
          token,
          action,
          session: session.current,
        }),
      });
      if (response.ok)
        return discussionResult.parse((await response.json()).data);
      if (
        action.action !== "read" ||
        (response.status !== 401 &&
          (session.current || response.status !== 503))
      )
        throw response.status;
    }
    const response = await fetch(`/s/${token}/notes/${note.id}/discussions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      credentials: "omit",
      signal,
      body: JSON.stringify(action),
    });
    if (!response.ok) throw response.status;
    return discussionResult.parse(await response.json());
  }
  function failed(status: unknown) {
    if (status === 404) {
      accessChanged();
      return;
    }
    if (status === 403 || status === 401) {
      setData(null);
      resetIdentity();
      setChoice(null);
      session.current = undefined;
      setReload(true);
      setError("Access changed. Reload the note.");
    } else
      setError(
        status === 429
          ? "Too many requests. Try again shortly."
          : "Comments couldn’t load.",
      );
  }
  async function read(
    signed: boolean,
    threadId?: string,
    page = 0,
    quiet = false,
  ) {
    if (lock.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lastRead.current = { threadId, page };
    if (!quiet) setLoading(true);
    setError("");
    try {
      const result = await send(
        { action: "read", threadId, page },
        signed,
        controller.signal,
      );
      if (!controller.signal.aborted) accept(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        setData(null);
        failed(error);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const refresh = useEffectEvent(() => {
    const { threadId, page } = lastRead.current;
    void read(expanded || !!session.current, threadId, page, true);
  });
  useEffect(() => {
    refresh();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", visible);
    const interval = setInterval(visible, 60000);
    return () => {
      request.current?.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  function open(ids?: string[], trigger?: HTMLElement) {
    if (lock.current) return;
    origin.current = trigger ?? null;
    setCapture(selectedPassage(article()));
    setExpanded(true);
    setChoice(ids && ids.length > 1 ? ids : null);
    setEditing(null);
    setConfirm(null);
    setComposing(false);
    void read(true, ids?.length === 1 ? ids[0] : undefined);
  }
  function close() {
    if (lock.current) return;
    dialog.current?.close();
    setExpanded(false);
    (origin.current?.isConnected
      ? origin.current
      : article()?.querySelector<HTMLElement>(".reader-comments-toggle")
    )?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!expanded || !dialog.current) return;
    const panel = dialog.current;
    const wide = window.matchMedia("(min-width: 1180px)");
    const place = () => {
      panel.close();
      if (wide.matches) panel.show();
      else panel.showModal();
      panel
        .querySelector<HTMLButtonElement>("[data-close-comments]")
        ?.focus({ preventScroll: true });
    };
    const release = fitOverlayViewport(panel);
    place();
    wide.addEventListener("change", place);
    return () => {
      wide.removeEventListener("change", place);
      panel.close();
      release();
    };
  }, [expanded]);
  useEffect(() => {
    if (!expanded) return;
    if (confirm)
      dialog.current
        ?.querySelector<HTMLButtonElement>("[data-cancel-removal]")
        ?.focus();
    else if (composing || editing) {
      const publicName = dialog.current?.querySelector<HTMLInputElement>(
        "input[name=publicName]",
      );
      const field =
        publicName && !publicName.value.trim()
          ? publicName
          : dialog.current?.querySelector("textarea");
      field?.focus();
    }
  }, [expanded, composing, editing, confirm]);
  async function write(action: Write) {
    if (lock.current || (!canPost && !data?.owner) || !session.current) return;
    if (draft.pending && draft.pending.operationId !== action.operationId)
      return;
    const draftKey = key;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lock.current = true;
    setPosting(true);
    setError("");
    setDrafts((prev) => ({
      ...prev,
      [draftKey]: {
        ...prev[draftKey],
        body: prev[draftKey]?.body ?? "",
        pending: action,
      },
    }));
    try {
      const result = await send(action, true, controller.signal);
      if (controller.signal.aborted) return;
      accept(result);
      setChoice(null);
      setConfirm(null);
      setDrafts((prev) => {
        const next = { ...prev };
        const text = next[draftKey]?.body;
        if (!text || ("body" in action && action.body === text))
          delete next[draftKey];
        else next[draftKey] = { body: text };
        return next;
      });
      setComposing(false);
      setEditing(null);
    } catch (status) {
      if (controller.signal.aborted) return;
      if (typeof status === "number" && status < 500) {
        setDrafts((prev) => ({
          ...prev,
          [draftKey]: { body: prev[draftKey]?.body ?? "" },
        }));
        if ([401, 403, 404].includes(status)) failed(status);
        else
          setError(
            status === 409
              ? "Discussion changed or its limit was reached. Check comments before trying again."
              : "Couldn’t post this change. Check comments and try again.",
          );
      }
      // An uncertain write keeps the original payload and operation ID with its draft.
    } finally {
      lock.current = false;
      if (!controller.signal.aborted) setPosting(false);
    }
  }
  async function post() {
    if (!allowed || !draft.body.trim()) return;
    if (composing) {
      const selection = capture && {
        ...capture,
        digest: await hashSource(note.content.slice(capture.from, capture.to)),
      };
      await write({
        action: "create",
        operationId: crypto.randomUUID(),
        body: draft.body,
        displayName: name,
        noteVersion: note.discussion!.version,
        selection,
      });
    } else if (active) {
      const target = {
        threadId: active.id,
        version: editing ? (draft.version ?? active.version) : active.version,
        operationId: crypto.randomUUID(),
        body: draft.body,
      };
      await write(
        editing
          ? { ...target, action: "edit", messageId: editing }
          : { ...target, action: "reply", displayName: name },
      );
    }
  }
  const showComposer =
    canPost &&
    (composing || (active && !choice && (!active.resolved || editing)));
  const newButton = canPost && !composing && !editing && !confirm && (
    <button
      className="shared-icon-action"
      aria-label="Add comment"
      title="Add comment"
      disabled={posting || loading}
      onClick={() => {
        setComposing(true);
        setEditing(null);
        setConfirm(null);
      }}
    >
      <Plus size={18} aria-hidden="true" />
    </button>
  );
  const host = expanded && article()?.closest(".shared-workspace");
  return (
    <Context.Provider value={{ open, expanded }}>
      <Threads.Provider value={data?.threads ?? noThreads}>
        <ActiveThread.Provider
          value={
            expanded && !choice && !composing ? (active?.id ?? null) : null
          }
        >
          {children}
        </ActiveThread.Provider>
      </Threads.Provider>
      {host &&
        createPortal(
          <dialog
            className="shared-discussion"
            aria-label="Comments"
            ref={dialog}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
          >
            <header>
              <h2>
                <MessageSquare size={17} aria-hidden="true" />
                {composing ? "New comment" : "Comments"}
              </h2>
              {newButton}
              <button
                data-close-comments
                aria-label="Close comments"
                title="Close comments"
                className="shared-icon-action"
                disabled={posting}
                onClick={close}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="shared-discussion-body">
              {error && (
                <div role="alert">
                  <p>{error}</p>
                  <button
                    onClick={() =>
                      reload
                        ? window.location.reload()
                        : void read(
                            true,
                            lastRead.current.threadId,
                            lastRead.current.page,
                          )
                    }
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    {reload ? "Reload note" : "Check comments"}
                  </button>
                </div>
              )}
              {loading && <p role="status">Loading comments…</p>}
              {data && !loading && (
                <>
                  {composing ? (
                    <>
                      <blockquote>
                        {capture
                          ? note.content.slice(capture.from, capture.to)
                          : "Whole note"}
                      </blockquote>
                    </>
                  ) : active && !choice ? (
                    <>
                      {data.threads.length > 1 && (
                        <button
                          disabled={posting}
                          onClick={() => {
                            setEditing(null);
                            setConfirm(null);
                            setChoice("all");
                          }}
                        >
                          <List size={15} aria-hidden="true" /> All discussions
                        </button>
                      )}
                      <div className="comment-location">
                        <span>
                          {active.excerpt && (
                            <Quote size={13} aria-hidden="true" />
                          )}
                          {active.excerpt ? "Passage" : "Whole note"}
                        </span>
                        {active.excerpt && (
                          <blockquote>{active.excerpt}</blockquote>
                        )}
                        {active.range && (
                          <button
                            disabled={posting}
                            onClick={() => {
                              const a = article();
                              close();
                              if (a && active.range)
                                goToPassage(a, active.range);
                            }}
                          >
                            <TextSelect size={15} aria-hidden="true" /> Go to
                            passage
                          </button>
                        )}
                        {active.excerpt && !active.range && (
                          <span>Passage changed</span>
                        )}
                      </div>
                      <ol>
                        {data.messages.map((m) => (
                          <li key={m.id}>
                            {m.body === null ? (
                              <p>Message removed</p>
                            ) : (
                              <>
                                <small className="shared-message-byline">
                                  {m.displayName} ·{" "}
                                  <time dateTime={m.createdAt}>
                                    {new Date(m.createdAt).toLocaleDateString()}
                                  </time>
                                </small>
                                <p>{m.body}</p>
                                {(canPost || data.owner) && (
                                  <div className="message-tools">
                                    {canPost && m.mine && (
                                      <button
                                        aria-label={`Edit message by ${m.displayName}`}
                                        title="Edit message"
                                        className="shared-icon-action"
                                        disabled={posting}
                                        onClick={() => {
                                          setEditing(m.id);
                                          setDrafts((prev) => ({
                                            ...prev,
                                            [`edit:${m.id}`]: prev[
                                              `edit:${m.id}`
                                            ] ?? {
                                              body: m.body!,
                                              version: active.version,
                                            },
                                          }));
                                        }}
                                      >
                                        <Pencil size={15} aria-hidden="true" />
                                      </button>
                                    )}
                                    {(m.mine || data.owner) && (
                                      <button
                                        aria-label={`Remove message by ${m.displayName}`}
                                        title="Remove message"
                                        className="shared-icon-action"
                                        disabled={posting}
                                        onClick={() =>
                                          setConfirm({
                                            action: "remove",
                                            operationId: crypto.randomUUID(),
                                            messageId: m.id,
                                            threadId: active.id,
                                            version: active.version,
                                          })
                                        }
                                      >
                                        <Trash2 size={15} aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </li>
                        ))}
                      </ol>
                      {data.page > 0 && (
                        <button
                          onClick={() =>
                            void read(true, active.id, data.page - 1)
                          }
                        >
                          <ArrowLeft size={15} aria-hidden="true" /> Earlier
                          messages
                        </button>
                      )}
                      {data.hasMore && (
                        <button
                          onClick={() =>
                            void read(true, active.id, data.page + 1)
                          }
                        >
                          Later messages{" "}
                          <ArrowRight size={15} aria-hidden="true" />
                        </button>
                      )}
                      {active.resolved && <p>Resolved</p>}
                    </>
                  ) : (
                    <>
                      {list?.length ? (
                        <ul>
                          {list.map((t) => (
                            <li key={t.id}>
                              <button
                                className="shared-thread-choice"
                                onClick={() => {
                                  setChoice(null);
                                  setEditing(null);
                                  setConfirm(null);
                                  void read(true, t.id);
                                }}
                              >
                                <span>
                                  {t.opening || "Message removed"}
                                  {t.resolved ? " · Resolved" : ""}
                                </span>
                                <ChevronRight size={16} aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>No shared comments yet.</p>
                      )}
                    </>
                  )}
                  {showComposer && !confirm && (
                    <>
                      {!editing && (
                        <label>
                          Public name
                          <input
                            name="publicName"
                            autoComplete="nickname"
                            value={name}
                            maxLength={60}
                            onChange={(e) => setName(e.target.value)}
                          />
                        </label>
                      )}
                      <label>
                        {composing
                          ? "Comment"
                          : editing
                            ? "Edit message"
                            : "Reply"}
                        <textarea
                          name="message"
                          value={draft.body}
                          maxLength={commentLimits.characters}
                          onChange={(e) => {
                            const body = e.target.value;
                            setDrafts((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], body },
                            }));
                          }}
                        />
                      </label>
                    </>
                  )}
                  {data.owner &&
                    active &&
                    !choice &&
                    !composing &&
                    !confirm &&
                    !editing && (
                      <div className="message-tools">
                        <button
                          disabled={!allowed}
                          onClick={() =>
                            void write({
                              action: "resolve",
                              operationId: crypto.randomUUID(),
                              threadId: active.id,
                              version: active.version,
                              resolved: !active.resolved,
                            })
                          }
                        >
                          {active.resolved ? (
                            <RotateCcw size={15} aria-hidden="true" />
                          ) : (
                            <Check size={15} aria-hidden="true" />
                          )}
                          {active.resolved ? "Reopen" : "Resolve"}
                        </button>
                        <button
                          disabled={!allowed}
                          onClick={() =>
                            setConfirm({
                              action: "delete",
                              operationId: crypto.randomUUID(),
                              threadId: active.id,
                              version: active.version,
                            })
                          }
                        >
                          <Trash2 size={15} aria-hidden="true" /> Delete
                          discussion
                        </button>
                      </div>
                    )}
                  {confirm && !draft.pending && (
                    <div>
                      <p>
                        {confirm.action === "delete"
                          ? "Delete this discussion and its replies?"
                          : "Remove this message?"}
                      </p>
                      <button
                        disabled={!allowed}
                        onClick={() => void write(confirm)}
                      >
                        <Trash2 size={15} aria-hidden="true" /> Confirm
                      </button>
                      <button
                        data-cancel-removal
                        disabled={posting}
                        onClick={() => setConfirm(null)}
                      >
                        <X size={15} aria-hidden="true" /> Cancel
                      </button>
                    </div>
                  )}
                  {data.permission === "comment" && !data.signedIn && (
                    <a
                      href="/sign-in"
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <LogIn size={16} aria-hidden="true" /> Sign in to comment
                    </a>
                  )}
                </>
              )}
            </div>
            {data &&
              !loading &&
              (draft.pending || (showComposer && !confirm)) && (
                <footer>
                  {draft.pending ? (
                    posting ? (
                      <p role="status">Saving…</p>
                    ) : (
                      <div className="shared-submit-row" role="alert">
                        Change not confirmed.
                        <button
                          className="shared-post"
                          onClick={() => void write(draft.pending!)}
                        >
                          <RefreshCw size={15} aria-hidden="true" />
                          Retry change
                        </button>
                      </div>
                    )
                  ) : (
                    <>
                      <small>
                        <Users size={15} aria-hidden="true" />
                        Visible on all discussion links to this note.
                      </small>
                      <div className="shared-submit-row">
                        {(composing || editing) && (
                          <button
                            onClick={() => {
                              setComposing(false);
                              setEditing(null);
                            }}
                          >
                            <ArrowLeft size={15} aria-hidden="true" />
                            Back
                          </button>
                        )}
                        <button
                          className="shared-post"
                          disabled={
                            !allowed ||
                            !draft.body.trim() ||
                            (!editing && !name.trim())
                          }
                          onClick={() => void post()}
                        >
                          {editing ? (
                            <Check size={15} aria-hidden="true" />
                          ) : (
                            <Send size={15} aria-hidden="true" />
                          )}
                          {composing
                            ? "Post comment"
                            : editing
                              ? "Save changes"
                              : "Post reply"}
                        </button>
                      </div>
                    </>
                  )}
                </footer>
              )}
          </dialog>,
          host,
        )}
    </Context.Provider>
  );
}

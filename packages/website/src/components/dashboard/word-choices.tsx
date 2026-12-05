"use client";

import { useClerk } from "@clerk/nextjs";
import { isolateHistory } from "@codemirror/commands";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  writingAvailabilitySchema,
  type WritingAvailability,
  type WritingSelection,
  type WritingWork,
} from "@lib/shared/writing-assistance";
import type { EditorView } from "@codemirror/view";
import { useWritingAnchor } from "./note-writing";

type Tool = "synonyms" | "antonyms";
type Operation = { id: string; tool: Tool };
function usableResult(work: WritingWork, active: Operation, original: string) {
  return (
    work.id === active.id &&
    work.tool === active.tool &&
    work.result?.tool === active.tool &&
    work.result.original === original &&
    work.status === "completed" &&
    Date.parse(work.expiresAt) > Date.now()
  );
}
class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly resetAt?: string,
  ) {
    super("Word choices unavailable");
  }
}

export default function WordChoices({
  word,
  onClose,
}: {
  word: WritingSelection & { view: EditorView; sessionId: string };
  onClose: (restore: boolean) => void;
}) {
  const clerk = useClerk();
  const { view, sessionId } = word;
  const anchor = useWritingAnchor(view, word.from, onClose);
  const close = useEffectEvent(() => onClose(false));
  const [availability, setAvailability] = useState<WritingAvailability | null>(
    null,
  );
  const [choice, setChoice] = useState<Tool | null>(null);
  const [work, setWork] = useState<WritingWork | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [canCheck, setCanCheck] = useState(false);
  const pending = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const operation = useRef<Operation | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const validSession = useCallback(
    () =>
      clerk.session?.id === sessionId &&
      clerk.session.status === "active" &&
      clerk.session.expireAt.getTime() > Date.now(),
    [clerk, sessionId],
  );
  const request = useCallback(
    async (path: string, body?: unknown, signal?: AbortSignal) => {
      if (!validSession()) throw new RequestError(401);
      const timeout = AbortSignal.timeout(10000);
      const response = await fetch(`/api/grove/word-choices/${path}`, {
        method: body === undefined ? "GET" : "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: {
          "Content-Type": "application/json",
          "X-Grove-Proofing-Session": sessionId,
          "X-Grove-Telemetry": "off",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const reply = await response.json();
      signal?.throwIfAborted();
      if (!validSession()) throw new RequestError(401);
      if (!response.ok)
        throw new RequestError(
          response.status,
          reply.error?.code,
          reply.error?.details?.resetAt,
        );
      return reply.data;
    },
    [sessionId, validSession],
  );
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const updates =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(`grove-word-choices:${clerk.user?.id}`)
        : null;
    channel.current = updates;
    if (updates) updates.onmessage = close;
    void request("consent", undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted)
          setAvailability(writingAvailabilitySchema.parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice("Word choices couldn’t load.");
      });
    const expires = setTimeout(
      close,
      Math.max(
        0,
        Math.min(
          2147483647,
          (clerk.session?.expireAt.getTime() ?? 0) - Date.now(),
        ),
      ),
    );
    return () => {
      clearTimeout(expires);
      controller.abort();
      updates?.close();
      const active = operation.current;
      operation.current = null;
      if (active && validSession())
        void request(`requests/${active.id}/cancel`, {}).catch(() => {});
    };
  }, [request, clerk, validSession]);
  const current = () =>
    validSession() &&
    !view.state.readOnly &&
    view.dom.isConnected &&
    !lifetime.current?.signal.aborted &&
    view.state.sliceDoc(word.from, word.to) === word.original;
  function accept(next: WritingWork, active: Operation) {
    if (!current() || active !== operation.current) return;
    if (
      next.id !== active.id ||
      next.tool !== active.tool ||
      (next.result &&
        (next.result.original !== word.original ||
          next.result.tool !== active.tool))
    ) {
      setNotice("The selection changed.");
      setWork(null);
      return;
    }
    setWork(next);
    setCanCheck(false);
    setNotice("");
  }
  async function status() {
    const active = operation.current;
    if (!active || pending.current || !current()) return;
    pending.current = true;
    try {
      accept(
        await request(
          `requests/${active.id}`,
          undefined,
          lifetime.current!.signal,
        ),
        active,
      );
    } catch {
      if (current()) {
        setCanCheck(true);
        setNotice("Request not confirmed.");
      }
    } finally {
      pending.current = false;
    }
  }
  const refresh = useEffectEvent(status);
  useEffect(() => {
    if (!work) return;
    const deadline = new Date(work.expiresAt).getTime();
    const expire = setTimeout(close, Math.max(0, deadline - Date.now()));
    const waiting = ["queued", "processing", "recovering", "backoff"].includes(
      work.status,
    );
    const timer =
      waiting && !notice
        ? setTimeout(() => {
            if (!document.hidden) void refresh();
          }, 1500)
        : undefined;
    function wake() {
      if (document.hidden) return;
      if (Date.now() >= deadline || !validSession()) close();
      else void refresh();
    }
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearTimeout(expire);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [work, notice, validSession]);
  async function generate(tool: Tool, confirm = false) {
    if (
      !current() ||
      pending.current ||
      operation.current ||
      !availability?.available ||
      !availability.authorized
    )
      return;
    setChoice(tool);
    if (!availability.consented && !confirm) return;
    pending.current = true;
    setBusy(true);
    try {
      if (!availability.consented) {
        const consent = writingAvailabilitySchema.parse(
          await request(
            "consent",
            { policy: availability.policy, accepted: true },
            lifetime.current!.signal,
          ),
        );
        if (!current() || !consent.consented) return;
        setAvailability(consent);
        channel.current?.postMessage("consent");
      }
      const active = { id: crypto.randomUUID(), tool };
      operation.current = active;
      accept(
        await request(
          "requests",
          {
            ...active,
            sessionId: crypto.randomUUID(),
            language: "en",
            sentence: word.original,
          },
          lifetime.current!.signal,
        ),
        active,
      );
    } catch (error) {
      if (!current()) return;
      if (error instanceof RequestError && error.status < 500) {
        operation.current = null;
        const reset = error.resetAt && new Date(error.resetAt);
        setNotice(
          error.code === "usage_limit"
            ? `Writing limit reached.${reset && Number.isFinite(reset.getTime()) ? ` Try again after ${reset.toLocaleString()}.` : ""}`
            : "Word choices are unavailable.",
        );
      } else {
        setCanCheck(!!operation.current);
        setNotice(
          operation.current
            ? "Request not confirmed."
            : "Consent not confirmed.",
        );
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function apply(value: string, copyOnly = false) {
    if (!operation.current || !current() || pending.current) return;
    pending.current = true;
    const active = operation.current;
    async function confirmedValue() {
      const next: WritingWork = await request(
        `requests/${active.id}`,
        undefined,
        lifetime.current!.signal,
      );
      if (
        !current() ||
        active !== operation.current ||
        !usableResult(next, active, word.original) ||
        !next.result?.alternatives.includes(value)
      )
        throw new Error("Word choice expired");
      return value;
    }
    try {
      if (copyOnly) {
        if (
          typeof ClipboardItem !== "undefined" &&
          navigator.clipboard?.write
        ) {
          // WebKit requires starting the write in the click, before the status
          // round trip. Only resolve the clipboard data after reauthorization.
          const data = confirmedValue().then(
            (text) => new Blob([text], { type: "text/plain" }),
          );
          await Promise.all([
            data,
            navigator.clipboard.write([
              new ClipboardItem({ "text/plain": data }),
            ]),
          ]);
        } else await navigator.clipboard.writeText(await confirmedValue());
        if (current()) onClose(true);
        return;
      }
      await confirmedValue();
      view.dispatch({
        changes: { from: word.from, to: word.to, insert: value },
        selection: { anchor: word.from + value.length },
        annotations: isolateHistory.of("full"),
        userEvent: "input.replace",
      });
      onClose(true);
    } catch {
      if (current())
        setNotice(
          copyOnly
            ? "Couldn’t copy this word."
            : "Couldn’t confirm this word choice.",
        );
    } finally {
      pending.current = false;
    }
  }
  const ready = availability?.available && availability.authorized;
  return (
    <section
      ref={anchor}
      className="grove-writing-card"
      role="dialog"
      aria-label={`Word choices for ${word.original}`}
      onBlur={(e) => {
        if (
          e.relatedTarget instanceof Node &&
          !e.currentTarget.contains(e.relatedTarget) &&
          !view.dom.contains(e.relatedTarget)
        )
          onClose(false);
      }}
    >
      <header>
        <strong dir="auto">{word.original}</strong>
        <button
          type="button"
          className="grove-writing-close"
          aria-label="Close word choices"
          onClick={() => onClose(true)}
        >
          ×
        </button>
      </header>
      {notice ? (
        <>
          <p role="status">{notice}</p>
          {canCheck && (
            <button type="button" onClick={() => void status()}>
              Check status
            </button>
          )}
        </>
      ) : !ready ? (
        <p role="status">
          {availability
            ? "Word choices are unavailable."
            : "Loading word choices…"}
        </p>
      ) : work?.status === "completed" && work.result ? (
        <div className="grove-writing-replacements">
          {work.result.alternatives.map((value) => (
            <div key={value} className="grove-writing-replacement-row">
              <button
                type="button"
                className="grove-writing-replacement"
                aria-label={`Replace “${word.original}” with “${value}”`}
                onClick={() => void apply(value)}
              >
                {value}
              </button>
              <button
                type="button"
                className="text-button"
                aria-label={`Copy “${value}”`}
                onClick={() => void apply(value, true)}
              >
                Copy
              </button>
            </div>
          ))}
        </div>
      ) : work || busy ? (
        <p role="status">
          {work &&
          ["cancelled", "failed", "expired", "uncertain"].includes(work.status)
            ? (
                {
                  cancelled: "Request cancelled.",
                  failed: "Couldn’t find alternatives.",
                  expired: "Word choices expired.",
                  uncertain: "Result not confirmed.",
                } as Record<string, string>
              )[work.status]
            : "Finding alternatives…"}
        </p>
      ) : choice && !availability.consented ? (
        <>
          <p>
            Send “{word.original}” to {availability.provider} for{" "}
            {choice === "antonyms" ? "opposite words" : "synonyms"}? Future word
            choices on this account send only the selected word when you choose
            a tool.
          </p>
          <button type="button" onClick={() => void generate(choice, true)}>
            Generate alternatives
          </button>
        </>
      ) : (
        <div className="grove-writing-actions">
          <button type="button" onClick={() => void generate("synonyms")}>
            Synonyms
          </button>
          <button type="button" onClick={() => void generate("antonyms")}>
            Opposite words
          </button>
        </div>
      )}
      {availability?.consented && !choice && !busy && (
        <details>
          <summary>Options</summary>
          <button
            type="button"
            onClick={async () => {
              if (pending.current) return;
              pending.current = true;
              try {
                await request(
                  "consent",
                  { policy: availability.policy, accepted: false },
                  lifetime.current!.signal,
                );
                channel.current?.postMessage("revoked");
                onClose(true);
              } catch {
                if (current()) setNotice("Consent change not confirmed.");
              } finally {
                pending.current = false;
              }
            }}
          >
            Withdraw word-choice consent
          </button>
        </details>
      )}
    </section>
  );
}

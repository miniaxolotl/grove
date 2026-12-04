"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { ConversationReply } from "@lib/shared/conversations";
import { answerEvidenceKey, plainAnswer } from "@/lib/ask-answer";
import { Dialog } from "./dialog";

export function AskCopyAnswer({
  result,
  load,
  disabled,
  question,
}: {
  result: ConversationReply;
  load: (signal: AbortSignal) => Promise<ConversationReply | undefined>;
  disabled: boolean;
  question: number;
}) {
  const active = useRef(false);
  const running = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [copying, setCopying] = useState(false);
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [manual, setManual] = useState<{ text: string; evidenceKey: string }>();
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      request.current?.abort();
    };
  }, []);
  const evidenceKey = answerEvidenceKey(result);
  if (manual && manual.evidenceKey !== evidenceKey) {
    // A refreshed/removed source must also revoke a manual-copy snapshot.
    setManual(undefined);
    setFailed(true);
    setStatus("The answer changed. Copy again.");
  }
  if (!plainAnswer(result)) return null;
  return (
    <div className="ask-copy-answer">
      <button
        type="button"
        className="text-button"
        disabled={disabled}
        aria-disabled={disabled || copying}
        aria-label={`Copy answer to question ${question}`}
        title={copied ? "Answer copied" : "Copy answer with source labels"}
        onClick={async () => {
          if (running.current) return;
          running.current = true;
          const controller = new AbortController();
          request.current = controller;
          setCopying(true);
          setCopied(false);
          setFailed(false);
          setStatus("Checking answer…");
          try {
            const current = await load(controller.signal);
            if (!active.current) return;
            const text = current && plainAnswer(current);
            if (!text) {
              setFailed(true);
              setStatus("This answer is no longer available.");
              return;
            }
            try {
              await navigator.clipboard.writeText(text);
              if (active.current) {
                setCopied(true);
                setStatus("Answer copied.");
              }
            } catch {
              if (active.current) {
                setStatus("");
                setManual({ text, evidenceKey });
              }
            }
          } catch {
            if (active.current) {
              setFailed(true);
              setStatus("Couldn’t check this answer. Try copying again.");
            }
          } finally {
            running.current = false;
            request.current = null;
            if (active.current) setCopying(false);
          }
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} Copy answer
      </button>
      <span role="status" className={failed ? undefined : "sr-only"}>
        {status}
      </span>
      {manual !== undefined && (
        <Dialog title="Copy answer" close={() => setManual(undefined)}>
          <p>Clipboard access is unavailable. Select the answer and copy it.</p>
          <textarea
            className="ask-copy-text"
            aria-label="Answer to copy"
            readOnly
            value={manual.text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </Dialog>
      )}
    </div>
  );
}

"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUp,
  Bold,
  Code,
  Eye,
  Italic,
  Link,
  List,
  ListOrdered,
  Plus,
  Quote,
  Square,
  Strikethrough,
  Type,
} from "lucide-react";
import { Markdown } from "./markdown";
import { ActionMenu } from "./ui/action-menu";
import { ASK_QUERY_MAX } from "@lib/shared/limits";
import type { AskSendBlocker } from "@lib/shared/conversations";
import { useAskComposerVisibility } from "./use-ask-composer-visibility";

export function AskComposer({
  value,
  onChange,
  onSend,
  onStop,
  pending,
  disabled = false,
  tools,
  additions,
  blocker,
  sources,
  onMention,
  focusRequest = 0,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: (format: "plain" | "markdown") => void;
  onStop: () => void;
  pending: boolean;
  disabled?: boolean;
  tools?: ReactNode;
  additions?: ReactNode;
  blocker?: {
    kind: AskSendBlocker;
    message: string;
    action?: { label: string; run: () => void };
  };
  sources?: ReactNode;
  focusRequest?: number;
  onMention?: (
    kind: "notes" | "notebooks",
    value: string,
    start: number,
    end: number,
  ) => void;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  useAskComposerVisibility(input);
  const selection = useRef({ start: value.length, end: value.length });
  const [formatted, setFormatted] = useState(false);
  const [preview, setPreview] = useState(false);
  const [limit, setLimit] = useState(false);
  useLayoutEffect(() => {
    const element = input.current!;
    const grow = () => {
      element.style.height = "0px";
      element.style.height = `${element.scrollHeight}px`;
    };
    grow();
    // Observe the container's width, not the textarea's changing height.
    let width: number | undefined;
    let frame = 0;
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== width) {
        width = entry.contentRect.width;
        // Growing changes the observed parent's height. Defer that write out of
        // observer delivery so WebKit can finish the current layout notification.
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(grow);
      }
    });
    resize.observe(element.parentElement!);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [value, formatted, preview]);
  useEffect(() => {
    // Passive reopen/recovery must not summon a phone keyboard or steal focus.
    if (
      !disabled &&
      window.matchMedia("(pointer: fine)").matches &&
      document.activeElement === document.body
    )
      input.current?.focus();
  }, [disabled]);
  useEffect(() => {
    if (focusRequest) input.current?.focus();
  }, [focusRequest]);
  function focus() {
    const { start, end } = selection.current;
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(start, end);
    });
  }
  function rememberSelection() {
    if (input.current && !preview)
      selection.current = {
        start: input.current.selectionStart,
        end: input.current.selectionEnd,
      };
  }
  function format(before: string, after = before, line = false) {
    const element = input.current!;
    rememberSelection();
    const { start, end } = selection.current;
    const from = line ? value.lastIndexOf("\n", start - 1) + 1 : start;
    const selected = value.slice(from, end);
    const insert = line
      ? selected
          .split("\n")
          .map(
            (text, index) =>
              `${before === "1. " ? `${index + 1}. ` : before}${text}`,
          )
          .join("\n")
      : `${before}${selected}${after}`;
    if (value.length - (end - from) + insert.length > ASK_QUERY_MAX) {
      setLimit(true);
      return;
    }
    setPreview(false);
    element.focus();
    element.setSelectionRange(from, end);
    // Native insertion retains the textarea's platform undo/redo stack.
    if (!document.execCommand("insertText", false, insert)) {
      element.setRangeText(insert, from, end, "end");
    }
    onChange(element.value);
    selection.current = {
      start: from + before.length,
      end: line ? from + insert.length : from + before.length + selected.length,
    };
    focus();
  }
  return (
    <form
      className={`ask-composer${formatted ? " is-formatted" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && !disabled && !blocker && value.trim()) {
          setPreview(false);
          onSend(formatted ? "markdown" : "plain");
        }
      }}
    >
      <div className="ask-draft-surface">
        {sources}
        {blocker && !pending && (
          <p
            id={`${id}-blocker`}
            data-blocker={blocker.kind}
            className={
              blocker.kind === "opening" ? "sr-only" : "ask-send-status"
            }
          >
            {blocker.message}{" "}
            {blocker.action && (
              <button
                type="button"
                className="text-button"
                onClick={blocker.action.run}
              >
                {blocker.action.label}
              </button>
            )}
          </p>
        )}
        {limit && (
          <p className="app-error" role="alert">
            Message is full. Shorten it before adding formatting.
          </p>
        )}
        {formatted && (
          <div
            className="ask-formatting"
            role="group"
            aria-label="Message formatting"
            onFocus={(event) => {
              const strip = event.currentTarget;
              if (strip.scrollWidth <= strip.clientWidth) return;
              const control = event.target.getBoundingClientRect();
              const bounds = strip.getBoundingClientRect();
              // Native focus can leave a partially visible action clipped. Reveal
              // only this strip, without scrolling the conversation or the page.
              if (control.left < bounds.left + 2) {
                strip.scrollLeft += control.left - bounds.left - 2;
              } else if (control.right > bounds.right - 2) {
                strip.scrollLeft += control.right - bounds.right + 2;
              }
            }}
          >
            {(
              [
                ["Bold", Bold, "**", "**", false],
                ["Italic", Italic, "_", "_", false],
                ["Strikethrough", Strikethrough, "~~", "~~", false],
                ["Link", Link, "[", "](https://)", false],
                ["Bullet list", List, "- ", "", true],
                ["Numbered list", ListOrdered, "1. ", "", true],
                ["Quote", Quote, "> ", "", true],
                ["Code", Code, "`", "`", false],
              ] as const
            ).map(([label, Icon, before, after, line]) => (
              <button
                type="button"
                className="app-icon"
                key={label}
                aria-label={label}
                title={label}
                disabled={disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => format(before, after, line)}
              >
                <Icon size={15} />
              </button>
            ))}
            <button
              type="button"
              className="app-icon ask-preview-toggle"
              aria-label="Preview message"
              title="Preview message"
              aria-pressed={preview}
              onClick={() => {
                rememberSelection();
                setPreview(!preview);
                if (preview) focus();
              }}
            >
              <Eye size={15} />
            </button>
          </div>
        )}
        <label className="sr-only" htmlFor={id}>
          Ask about your notes
        </label>
        <textarea
          ref={input}
          id={id}
          value={value}
          rows={1}
          maxLength={ASK_QUERY_MAX}
          disabled={disabled}
          hidden={preview}
          placeholder="Ask about your notes…"
          aria-describedby={`${id}-hint${blocker && !pending ? ` ${id}-blocker` : ""}`}
          onSelect={(event) => {
            selection.current = {
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            };
          }}
          onBlur={rememberSelection}
          onChange={(event) => {
            setLimit(false);
            onChange(event.target.value);
            if (!(event.nativeEvent as InputEvent).isComposing) {
              const end = event.target.selectionStart;
              const match = /(?:^|\s)@(note|notebook)\s$/.exec(
                event.target.value.slice(0, end),
              );
              if (match)
                onMention?.(
                  match[1] === "note" ? "notes" : "notebooks",
                  event.target.value,
                  end - match[1].length - 2,
                  end,
                );
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (
              ["Tab", "Enter"].includes(event.key) &&
              !event.shiftKey &&
              !event.metaKey &&
              !event.ctrlKey &&
              onMention
            ) {
              const end = event.currentTarget.selectionStart;
              const match = /(?:^|\s)@(note|notebook)$/.exec(
                value.slice(0, end),
              );
              if (match) {
                event.preventDefault();
                onMention(
                  match[1] === "note" ? "notes" : "notebooks",
                  value,
                  end - match[1].length - 1,
                  end,
                );
                return;
              }
            }
            if (
              formatted &&
              (event.metaKey || event.ctrlKey) &&
              ["b", "i"].includes(event.key.toLowerCase())
            ) {
              event.preventDefault();
              format(event.key.toLowerCase() === "b" ? "**" : "_");
              return;
            }
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              (event.metaKey ||
                event.ctrlKey ||
                (!formatted && !window.matchMedia("(pointer: coarse)").matches))
            ) {
              event.preventDefault();
              if (!pending) event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {preview && (
          <div className="ask-message-preview" aria-label="Message preview">
            <Markdown>{value || "Your message preview"}</Markdown>
          </div>
        )}
        <div className="ask-composer-footer">
          {additions && (
            <ActionMenu
              label="Add to question"
              icon={<Plus size={20} />}
              align="start"
            >
              {additions}
            </ActionMenu>
          )}
          <button
            type="button"
            className="app-icon ask-format-toggle"
            aria-label="Markdown input"
            title={formatted ? "Switch to plain text" : "Show formatting"}
            aria-pressed={formatted}
            aria-expanded={formatted}
            onClick={() => {
              rememberSelection();
              setFormatted(!formatted);
              setPreview(false);
              focus();
            }}
          >
            <Type size={18} aria-hidden="true" />
            <span>Markdown</span>
          </button>
          <span id={`${id}-hint`}>
            {formatted
              ? "Markdown · ⌘ / Ctrl ↵ to send"
              : "Shift ↵ for a new line"}
          </span>
          {value.length > 5400 && (
            <small>
              {value.length.toLocaleString()} / {ASK_QUERY_MAX.toLocaleString()}
            </small>
          )}
          <div className="ask-response-options">
            {tools}
            {pending ? (
              <button
                type="button"
                className="ask-send"
                aria-label="Stop answer"
                onClick={onStop}
              >
                <Square size={15} />
              </button>
            ) : (
              <button
                className="ask-send"
                aria-label="Send question"
                disabled={disabled || !!blocker || !value.trim()}
                aria-describedby={blocker ? `${id}-blocker` : undefined}
              >
                <ArrowUp size={18} />
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

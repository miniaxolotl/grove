"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import {
  dictionaryWordKey,
  writingMessage,
  personalWordLimit,
  type WritingIssue,
  type WritingPatch,
  type WritingSettings,
} from "@lib/shared/writing-settings";
import { isolateHistory } from "@codemirror/commands";
import { resolveWritingLocale } from "@lib/shared/writing-locales";
import { openWritingChecker } from "@/lib/writing/harper";
import { useEnhancedConsent } from "@/lib/writing/enhanced";
import {
  EditorChecks,
  type CheckState,
  type WritingStatus,
} from "@/lib/writing/editor-checks";
import {
  loadWritingSettings,
  NATIVE_WRITING_ATTRIBUTE,
  saveWritingSettings,
  subscribeWritingSettings,
  changeWritingSettings,
  defaultWritingSettings,
} from "@/lib/writing/settings";
import {
  setWritingIssues,
  setActiveWritingIssue,
} from "@/lib/writing/proofing";
import {
  placeWritingOverlay,
  writingIssueText,
  writingReplacementText,
} from "@lib/shared/writing-ui";
import { overlayViewport } from "./ui/overlay-focus";

const blank: CheckState = {
  issues: [],
  status: "idle",
  notice: "",
  enhancedStatus: "",
};
export function useWritingProofing(
  view: EditorView | null,
  {
    disabled,
    preview,
    noteId,
  }: { disabled?: boolean; preview?: boolean; noteId?: string },
) {
  const [settings, setSettings] = useState<WritingSettings>(
    defaultWritingSettings,
  );
  const [result, setResult] = useState<CheckState>(blank);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [wordPending, setWordPending] = useState(false);
  const wordRequest = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const active =
    hydrated &&
    !preview &&
    !disabled &&
    settings.enabled &&
    (settings.grammar || settings.spelling);
  const context = useRef({
    view,
    noteId,
    locale: settings.locale,
    selectedId,
    active,
  });
  useLayoutEffect(() => {
    context.current = {
      view,
      noteId,
      locale: settings.locale,
      selectedId,
      active,
    };
    return () => {
      context.current = { ...context.current, active: false };
    };
  }, [view, noteId, settings.locale, selectedId, active]);
  const {
    grant: consent,
    request,
    current,
  } = useEnhancedConsent(!!view && active);
  const grant = consent?.enabled ? consent : null;
  const worker = useRef<ReturnType<typeof openWritingChecker> | null>(null);
  const controller = useRef<EditorChecks | null>(null);
  const ignored = useRef<WritingIssue[]>([]);
  const ignoredLocale = useRef(settings.locale);
  useLayoutEffect(() => {
    ignored.current = [];
    return () => {
      worker.current?.dispose();
      worker.current = null;
    };
  }, [view, noteId]);
  useLayoutEffect(() => {
    if (!active || !view) return;
    if (ignoredLocale.current !== settings.locale) {
      ignored.current = [];
      ignoredLocale.current = settings.locale;
      setSelectedId(null);
      setResult(blank);
    }
    const checks = new EditorChecks(
      view,
      settings,
      { grant, request, current },
      worker,
      ignored,
      setResult,
    );
    controller.current = checks;
    return () => {
      checks.stop();
      controller.current = null;
    };
  }, [active, view, settings, grant, request, current, noteId]);
  useEffect(() => {
    const refresh = () => {
      setSettings(loadWritingSettings());
      setHydrated(true);
    };
    refresh();
    return subscribeWritingSettings(refresh);
  }, []);
  useEffect(() => {
    if (!view) return;
    // Preserve first-party ownership even when the writer opts out.
    document.documentElement.setAttribute(NATIVE_WRITING_ATTRIBUTE, "true");
    const previous = view.contentDOM.getAttribute("spellcheck");
    view.contentDOM.setAttribute("spellcheck", active ? "false" : "true");
    return () => {
      document.documentElement.removeAttribute(NATIVE_WRITING_ATTRIBUTE);
      if (previous === null) view.contentDOM.removeAttribute("spellcheck");
      else view.contentDOM.setAttribute("spellcheck", previous);
    };
  }, [view, active]);
  const issues = active ? result.issues : blank.issues;
  const visible = useMemo(
    () => (settings.highlights ? issues : []),
    [issues, settings.highlights],
  );
  useEffect(() => {
    if (view) view.dispatch({ effects: setWritingIssues.of(visible) });
  }, [view, visible]);
  useEffect(() => {
    if (!view || !active) return;
    const click = (event: MouseEvent) => {
      if (!event.isTrusted || !view.state.selection.main.empty) return;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const hit = issues.find(
        (i) => pos !== null && i.from <= pos && pos <= i.to,
      );
      if (hit) {
        setSelectedId(hit.id);
        setListOpen(false);
        setNotice("");
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.isTrusted && event.altKey && event.key === "Enter") {
        event.preventDefault();
        setListOpen(true);
      }
    };
    view.dom.addEventListener("click", click);
    view.dom.addEventListener("keydown", key);
    return () => {
      view.dom.removeEventListener("click", click);
      view.dom.removeEventListener("keydown", key);
    };
  }, [view, issues, active]);
  const selected = issues.find((i) => i.id === selectedId) ?? null;
  useEffect(() => {
    view?.dispatch({
      effects: setActiveWritingIssue.of(listOpen ? null : selected),
    });
  }, [view, selected, listOpen]);
  const applyReplacement = (
    issue: WritingIssue,
    replacement: string,
    similar = false,
    focus = true,
  ) => {
    const currentSettings =
      JSON.stringify(loadWritingSettings()) === JSON.stringify(settings);
    const changes =
      currentSettings &&
      controller.current?.replacementChanges(issue, replacement, similar);
    if (!view || !changes) {
      setNotice("Writing changed. Check again before applying.");
      return false;
    }
    view.dispatch({
      changes,
      ...(focus
        ? { selection: { anchor: changes[0].from + replacement.length } }
        : {}),
      annotations: isolateHistory.of("full"),
      userEvent: "input.proofing",
    });
    if (focus) view.focus();
    setNotice("");
    setSelectedId(null);
    return true;
  };
  const updateSettings = (patch: WritingPatch) => {
    void saveWritingSettings(patch).then(setSettings, () =>
      setNotice("Not saved. Try again."),
    );
  };
  const addWord = async (word: string) => {
    if (wordRequest.current) return;
    const origin = context.current;
    const source = view?.state.doc.toString();
    const current = () =>
      origin.active &&
      context.current === origin &&
      !!view?.dom.isConnected &&
      view.state.doc.toString() === source;
    const { words } = loadWritingSettings();
    if (words.some((w) => dictionaryWordKey(w) === dictionaryWordKey(word)))
      return;
    if (words.length >= personalWordLimit) {
      setNotice("Dictionary full. Remove a word in Writing settings first.");
      return;
    }
    wordRequest.current = true;
    setWordPending(true);
    try {
      await changeWritingSettings({ addWord: word });
      if (current()) {
        setSelectedId(null);
        view?.focus();
      }
    } catch {
      if (current())
        setNotice(
          "Couldn’t add that word. Check dictionary space in Writing settings.",
        );
    } finally {
      wordRequest.current = false;
      setWordPending(false);
    }
  };
  const onUpdate = useCallback((update: ViewUpdate) => {
    controller.current?.change(update);
    if (update.docChanged) setSelectedId(null);
  }, []);
  return {
    settings,
    localGrammar: !!resolveWritingLocale(settings.locale)?.localGrammar,
    updateSettings,
    selected,
    selectIssue: setSelectedId,
    issues,
    visible,
    alternatives: selected?.replacements ?? [],
    applyReplacement,
    ignoreIssue: (issue: WritingIssue, similar = false) => {
      if (!controller.current?.ignore(issue, similar)) {
        setNotice("Writing changed. Check again before ignoring.");
        return false;
      }
      setNotice("");
      setSelectedId(null);
      return true;
    },
    jumpToIssue: (issue: WritingIssue) => {
      if (
        !view ||
        !issues.includes(issue) ||
        view.state.sliceDoc(issue.from, issue.to) !== issue.original
      ) {
        setNotice("Writing changed. Check again before jumping.");
        return false;
      }
      setSelectedId(null);
      view.dispatch({
        selection: { anchor: issue.from, head: issue.to },
        scrollIntoView: true,
      });
      view.focus();
      return true;
    },
    addWord,
    wordPending,
    checkNow: () => {
      setNotice("");
      return controller.current?.checkLocal();
    },
    checkEnhanced: () => controller.current?.manual(),
    enhanced: grant?.enabled,
    enhancedStatus: result.enhancedStatus,
    listOpen,
    setListOpen,
    status: active ? result.status : ("off" as const),
    notice: notice || result.notice,
    onUpdate,
  };
}

export function writingCategoryLabel(rule: WritingIssue["rule"]): string {
  return rule === "spelling" ? "Spelling" : "Grammar";
}

/** Compact anchored card: one issue, short explanation, replacements, actions. */
export function WritingIssueCard({
  view,
  issue,
  alternatives,
  notice,
  onApply,
  onIgnore,
  onAddWord,
  onClose,
  onAllIssues,
  wordPending,
}: {
  view: EditorView | null;
  issue: WritingIssue;
  alternatives: string[];
  notice: string;
  onApply: (replacement: string) => void;
  onIgnore: () => void;
  onAddWord: () => void;
  onClose: (restoreFocus: boolean) => void;
  onAllIssues: () => void;
  wordPending?: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || !view) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const coords = view.coordsAtPos(Math.max(0, issue.from));
      const editor = view.scrollDOM.getBoundingClientRect();
      if (!coords || coords.top < editor.top || coords.bottom > editor.bottom) {
        closeRef.current(false);
        return;
      }
      const viewport = overlayViewport();
      const width = `${Math.min(340, viewport.width - 24)}px`;
      if (card.style.width !== width) card.style.width = width;
      const rect = card.getBoundingClientRect();
      const placement = placeWritingOverlay(
        coords,
        {
          left: viewport.left,
          top: viewport.top,
          right: viewport.left + viewport.width,
          bottom: viewport.top + viewport.height,
        },
        {
          width: rect.width,
          height: Math.max(rect.height, card.scrollHeight + 2),
        },
      );
      if (!placement) {
        closeRef.current(false);
        return;
      }
      Object.assign(card.style, {
        top: `${placement.top}px`,
        left: `${placement.left}px`,
        maxHeight: `${placement.maxHeight}px`,
        visibility: "visible",
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const pointer = (event: PointerEvent) => {
      if (!event.composedPath().includes(card)) closeRef.current(false);
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        !(event.target instanceof Node) ||
        (!card.contains(event.target) && !view.dom.contains(event.target))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const options = card.querySelector<HTMLDetailsElement>("details[open]");
      if (options) {
        options.open = false;
        options.querySelector("summary")?.focus({ preventScroll: true });
      } else closeRef.current(true);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(card);
    observer.observe(view.scrollDOM);
    place();
    if (
      card.style.visibility === "visible" &&
      !matchMedia("(any-pointer: coarse)").matches
    )
      card
        .querySelector<HTMLButtonElement>(".grove-writing-replacement, button")
        ?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [view, issue]);
  const source = view?.state.doc.toString() ?? "";
  const contextFrom = Math.max(0, issue.from - 28);
  const contextTo = Math.min(source.length, issue.to + 28);
  const replacementButton = (replacement: string) => (
    <button
      key={replacement}
      type="button"
      className="grove-writing-replacement"
      aria-label={
        replacement
          ? `Replace “${writingIssueText(issue.original)}” with “${writingReplacementText(issue.original, replacement)}”`
          : `Remove “${writingIssueText(issue.original)}”`
      }
      onClick={() => onApply(replacement)}
    >
      {writingReplacementText(issue.original, replacement)}
    </button>
  );
  return (
    <section
      ref={ref}
      role="dialog"
      aria-label={`Writing suggestion: ${writingCategoryLabel(issue.rule)}`}
      className="grove-writing-card"
      data-writing-kind={issue.rule === "spelling" ? "spelling" : "grammar"}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (
          next instanceof Node &&
          !event.currentTarget.contains(next) &&
          !view?.dom.contains(next)
        )
          onClose(false);
      }}
    >
      <header>
        <strong>{writingCategoryLabel(issue.rule)}</strong>
        <button
          type="button"
          className="grove-writing-close"
          onClick={() => onClose(true)}
          aria-label="Close suggestion"
        >
          ×
        </button>
      </header>
      <p className="grove-writing-excerpt" dir="auto">
        {contextFrom > 0 ? "…" : ""}
        {source.slice(contextFrom, issue.from)}
        <mark>{writingIssueText(issue.original)}</mark>
        {source.slice(issue.to, contextTo)}
        {contextTo < source.length ? "…" : ""}
      </p>
      {alternatives.length > 0 && (
        <div className="grove-writing-replacements">
          {replacementButton(alternatives[0])}
        </div>
      )}
      {issue.rule !== "spelling" && (
        <p className="grove-writing-explanation">
          {writingMessage(issue.message, loadWritingSettings().locale)}
        </p>
      )}
      {notice ? (
        <p className="grove-writing-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <div className="grove-writing-actions">
        <button
          type="button"
          aria-label={`Ignore “${writingIssueText(issue.original)}”`}
          onClick={onIgnore}
        >
          Ignore
        </button>
        <button type="button" onClick={onAllIssues}>
          All issues
        </button>
        {(alternatives.length > 1 || issue.rule === "spelling") && (
          <details className="grove-writing-options">
            <summary>Options</summary>
            {alternatives.slice(1).map(replacementButton)}
            {issue.rule === "spelling" && (
              <button
                type="button"
                disabled={wordPending}
                aria-label={`Add word “${issue.original}”`}
                onClick={onAddWord}
              >
                Add word
              </button>
            )}
          </details>
        )}
      </div>
    </section>
  );
}

/** Quiet status affordance: at most one restrained button near the editor. */
export function WritingStatusButton({
  status,
  count,
  onOpen,
  onRetry,
}: {
  status: WritingStatus;
  count: number;
  onOpen: () => void;
  onRetry: () => void;
}) {
  if (status === "off" || status === "idle") return null;
  if (status === "checking")
    return (
      <span className="grove-writing-status" role="status">
        Checking…
      </span>
    );
  if (status === "unavailable")
    return (
      <button type="button" className="grove-writing-status" onClick={onRetry}>
        Retry writing checks
      </button>
    );
  if (count === 0) return null;
  return (
    <button
      type="button"
      className="grove-writing-status"
      onClick={onOpen}
      title="Writing suggestions · Alt+Enter"
    >
      {count} suggestion{count === 1 ? "" : "s"}
    </button>
  );
}

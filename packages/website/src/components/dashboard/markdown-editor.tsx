"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import type { Nodes } from "mdast";
import {
  EditorView,
  drawSelection,
  keymap,
  placeholder as editorPlaceholder,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  redo,
  undo,
  undoDepth,
  redoDepth,
  isolateHistory,
} from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { tags } from "@lezer/highlight";
import {
  Bold,
  Italic,
  Heading2,
  List,
  ListChecks,
  Code,
  Link as LinkIcon,
  Quote,
  Undo2,
  Redo2,
  ListTree,
  Type,
  SpellCheck,
} from "lucide-react";
import { Markdown } from "./markdown";
import { liveMarkdown, prefixLines, wrapSelection } from "./markdown-surface";
import { SegmentedControl } from "./ui/segmented-control";
import {
  matchesShortcut,
  shortcutHint,
  shortcuts,
} from "@/lib/workspace-shortcuts";
import { isActiveSurface } from "@/lib/workspace-keyboard";
import { IconButton } from "./ui/button";
import { ActionMenu } from "./ui/action-menu";
import { InspectorDialog } from "./ui/inspector-dialog";
import { RecordingControl } from "./recording-control";
import { errorMessage } from "@/lib/dashboard-api";
import { ReadAloud } from "./speech-controls";
import {
  noteOutline as noteHeadings,
  headingFromHash,
  type NoteHeading,
} from "@/lib/note-headings";
import { NoteOutline } from "./note-outline";
import { useWorkspaceNavigationState } from "./workspace-navigation-state";
import { useWorkspaceCommands } from "./workspace-commands";
import { workspaceCommand } from "@/lib/workspace-commands";
import { NoteContextMenu } from "./note-context-menu";
import {
  NoteComments,
  commentMarks,
  type CommentLauncher,
} from "./note-comments";
import { NOTE_CONTENT_MAX } from "@lib/shared/limits";
import { writingField, writingActiveField } from "@/lib/writing/proofing";
import {
  useWritingProofing,
  WritingIssueCard,
  WritingStatusButton,
} from "./note-writing";
import { WritingSuggestions } from "./writing-suggestions";
import { findGroveLinks } from "@lib/shared/internal-link-source";
import { parseSectionHref } from "@lib/shared/linked-sections";
import { LinkEditor, type LinkDraft } from "./link-editor";
import { SectionPicker } from "./section-picker";
import { parseNoteMarkdown } from "@lib/shared/markdown";
import { useNoteDrafts } from "./note-drafts";

const formattingActions = [
  { name: "Undo", icon: Undo2, run: undo, reading: true },
  { name: "Redo", icon: Redo2, run: redo, reading: true },
  {
    name: "Heading",
    icon: Heading2,
    run: (view: EditorView) => prefixLines(view, "## "),
  },
  {
    name: "Bold",
    icon: Bold,
    run: (view: EditorView) => wrapSelection(view, "**"),
  },
  {
    name: "Italic",
    icon: Italic,
    run: (view: EditorView) => wrapSelection(view, "_"),
  },
  {
    name: "Bullet list",
    icon: List,
    run: (view: EditorView) => prefixLines(view, "- "),
  },
  {
    name: "Checklist",
    icon: ListChecks,
    run: (view: EditorView) => prefixLines(view, "- [ ] "),
  },
  {
    name: "Quote",
    icon: Quote,
    run: (view: EditorView) => prefixLines(view, "> "),
  },
  {
    name: "Code",
    icon: Code,
    run: (view: EditorView) => wrapSelection(view, "`"),
  },
];

const highlighting = HighlightStyle.define([
  { tag: tags.heading, class: "cm-note-heading-text" },
  { tag: tags.strong, class: "cm-note-strong" },
  { tag: tags.emphasis, class: "cm-note-emphasis" },
  { tag: tags.monospace, class: "cm-note-code" },
  { tag: [tags.link, tags.url], class: "cm-note-link" },
  { tag: tags.processingInstruction, class: "cm-note-marker" },
  { tag: tags.strikethrough, class: "cm-note-strike" },
]);

export function MarkdownEditor({
  value,
  onChange,
  placeholder,
  disabled = false,
  fullPage = false,
  preview = false,
  onPreviewChange,
  presentation = "page",
  children,
  media,
  upload,
  speechReady = false,
  commentNote,
  noteId,
  sessionKey,
}: {
  value: string;
  onChange: (value: string, immediate?: boolean) => void;
  placeholder?: string;
  disabled?: boolean;
  fullPage?: boolean;
  preview?: boolean;
  onPreviewChange?: (preview: boolean) => void;
  presentation?: "page" | "drawer" | "expanded" | "focus";
  children?: ReactNode;
  media?: { noteId: string; version?: number; live?: boolean };
  upload?: (file: File, signal: AbortSignal) => Promise<string>;
  speechReady?: boolean;
  commentNote?: {
    id: string;
    projectId: string | null;
    version: number;
    source: string;
    ready: boolean;
  };
  noteId?: string;
  sessionKey?: string;
}) {
  const id = useId();
  const drafts = useNoteDrafts();
  const initialSessionKey = useRef(sessionKey);
  const documentValue = value.replace(/\r\n?/g, "\n");
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const previousScroll = useRef(0);
  const view = useRef<EditorView | null>(null);
  const commentLauncher = useRef<CommentLauncher | null>(null);
  const [linkDraft, setLinkDraft] = useState<
    | (LinkDraft & {
        editor: EditorView;
        doc: EditorState["doc"];
        from: number;
        to: number;
        noteId?: string;
        version?: number;
        section: boolean;
      })
    | null
  >(null);
  function openLink(editor: EditorView, section = false) {
    if (disabled || preview || editor.state.readOnly) return false;
    const source = editor.state.doc.toString();
    const selection = editor.state.selection.main;
    const existing = findGroveLinks(source, window.location.origin).find(
      (link) =>
        selection.from >= link.from &&
        selection.to <= link.to &&
        (!section ||
          (parseSectionHref(link.resource.href) &&
            selection.from > link.from &&
            selection.to < link.to)),
    );
    const label = existing?.label ?? source.slice(selection.from, selection.to);
    setLinkDraft({
      section,
      editor,
      doc: editor.state.doc,
      from: existing?.from ?? selection.from,
      to: existing?.to ?? selection.to,
      noteId,
      version: media?.version,
      href: existing?.resource.href ?? "",
      label: label || "Link",
      followTitle: existing?.followTitle ?? !label.trim(),
      editing: !!existing,
    });
    return true;
  }
  const openLinkFromKey = useEffectEvent((editor: EditorView) =>
    openLink(editor),
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const [recordingStatus, setRecordingStatus] = useState<HTMLDivElement | null>(
    null,
  );
  const uploadWork = useRef<AbortController | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [retryFile, setRetryFile] = useState<File | null>(null);
  const drag = useRef<{ from: number; to: number; source: string } | null>(
    null,
  );
  const [dragToken] = useState(() => crypto.randomUUID());
  const insertImage = async (file: File, destination?: number) => {
    setRetryFile(file);
    if (!upload || uploadWork.current) {
      setUploadError("Save the note and its changes before adding an image.");
      return;
    }
    const controller = new AbortController();
    uploadWork.current = controller;
    setRetryFile(file);
    setUploading(true);
    setUploadError("");
    try {
      const markdown = await upload(file, controller.signal);
      if (controller.signal.aborted || !view.current) return;
      const editor = view.current;
      if (editor.state.doc.length + markdown.length + 2 > NOTE_CONTENT_MAX) {
        setUploadError(
          "The image uploaded, but the note is full. Shorten it and retry to insert the image.",
        );
        return;
      }
      editor.dispatch({
        changes: {
          from: Math.min(
            destination ?? editor.state.selection.main.head,
            editor.state.doc.length,
          ),
          insert: `\n${markdown}\n`,
        },
        annotations: isolateHistory.of("full"),
        userEvent: "input.media",
      });
      setRetryFile(null);
    } catch (error) {
      if (!controller.signal.aborted)
        setUploadError(errorMessage(error, "Upload not confirmed. Try again."));
    } finally {
      if (uploadWork.current === controller) {
        uploadWork.current = null;
        setUploading(false);
      }
    }
  };
  useEffect(
    () => () => {
      uploadWork.current?.abort();
    },
    [],
  );
  const initial = useRef({ value: documentValue, placeholder });
  const change = useRef(onChange);
  const reading = useRef(preview);
  const compartments = useRef({
    mode: new Compartment(),
    editable: new Compartment(),
    writing: new Compartment(),
  });
  const [writingMode, setWritingMode] = useState<"live" | "source">("live");
  const mode = preview ? "preview" : writingMode;
  const [proofingView, setProofingView] = useState<EditorView | null>(null);
  const proofing = useWritingProofing(proofingView, {
    noteId,
    disabled,
    preview: mode === "preview",
  });
  const observeProofing = useEffectEvent(proofing.onUpdate);
  const moveImage = (from: number, to: number, destination: number) => {
    const editor = view.current;
    if (
      !editor ||
      disabled ||
      editor.state.readOnly ||
      editor.state.doc.toString() !== documentValue
    )
      return;
    const start = value.slice(0, from).replace(/\r\n?/g, "\n").length;
    const end = value.slice(0, to).replace(/\r\n?/g, "\n").length;
    const target = value.slice(0, destination).replace(/\r\n?/g, "\n").length;
    if (target >= start && target <= end) return;
    if (editor.state.doc.length + 4 > NOTE_CONTENT_MAX) {
      setUploadError("Shorten the note before moving the image.");
      return;
    }
    const source = editor.state.sliceDoc(start, end);
    editor.dispatch({
      changes: [
        { from: start, to: end, insert: "" },
        { from: target, insert: `\n\n${source}\n\n` },
      ].sort((a, b) => a.from - b.from),
      annotations: isolateHistory.of("full"),
      userEvent: "move.media",
    });
  };
  const workspaceDrop = useEffectEvent((event: globalThis.DragEvent) => {
    const files = event.dataTransfer?.files;
    const internal =
      event.dataTransfer?.getData("application/x-grove-media") === dragToken;
    if (!files?.length && !internal) return;
    event.preventDefault();
    event.stopPropagation();
    if (!internal && files && files.length > 1) {
      setUploadError("Drop one image at a time.");
      return;
    }
    const editor = view.current;
    if (!editor) return;
    let target = value.length;
    if (preview) {
      const block =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-source-from]")
          : null;
      if (block) {
        const rect = block.getBoundingClientRect();
        target = Number(
          event.clientY < rect.top + rect.height / 2
            ? block.dataset.sourceFrom
            : block.dataset.sourceTo,
        );
      }
    } else {
      const normalized =
        editor.posAtCoords({ x: event.clientX, y: event.clientY }) ??
        editor.state.doc.length;
      target = 0;
      for (
        let index = 0;
        index < normalized && target < value.length;
        index++, target++
      )
        if (value[target] === "\r" && value[target + 1] === "\n") target++;
    }
    if (internal && drag.current) {
      const source = drag.current;
      drag.current = null;
      if (value.slice(source.from, source.to) === source.source)
        moveImage(source.from, source.to, target);
    } else if (files?.[0])
      void insertImage(
        files[0],
        value.slice(0, target).replace(/\r\n?/g, "\n").length,
      );
  });
  useEffect(() => {
    const surface = host.current?.closest("form");
    if (!surface) return;
    const over = (event: globalThis.DragEvent) => {
      if (
        event.dataTransfer?.types.some((type) =>
          ["Files", "application/x-grove-media"].includes(type),
        )
      )
        event.preventDefault();
    };
    const drop = (event: globalThis.DragEvent) => workspaceDrop(event);
    surface.addEventListener("dragover", over);
    surface.addEventListener("drop", drop, true);
    return () => {
      surface.removeEventListener("dragover", over);
      surface.removeEventListener("drop", drop, true);
    };
  }, []);
  const [outline, setOutline] = useState(false);
  const pendingJump = useRef<NoteHeading | null>(null);
  const [activeHeading, setActiveHeading] = useState(0);
  const navigation = useWorkspaceNavigationState();
  const pinned = navigation?.state.pinned ?? false;
  const togglePin = () => navigation?.update({ pinned: !pinned });
  const [historyState, setHistoryState] = useState({
    undo: false,
    redo: false,
  });
  const limit = value.length > NOTE_CONTENT_MAX;
  const headings = useMemo(() => noteHeadings(documentValue), [documentValue]);
  const previewHeadings = useMemo(
    () => (value === documentValue ? headings : noteHeadings(value)),
    [value, documentValue, headings],
  );
  const trackingFrame = useRef<number>(0);
  const queueTracking = useEffectEvent(
    (source: "cursor" | "scroll" = "scroll") => {
      cancelAnimationFrame(trackingFrame.current);
      trackingFrame.current = requestAnimationFrame(() => trackHeading(source));
    },
  );
  useEffect(() => {
    change.current = onChange;
    reading.current = preview;
  }, [onChange, preview]);
  const rememberEditor = useEffectEvent((editor: EditorView) => {
    if (!drafts || !sessionKey) return;
    const json = editor.state.toJSON({ history: historyField });
    drafts.editors.delete(sessionKey);
    // Bound both total retained editors and any unusually long edit history.
    if (new TextEncoder().encode(JSON.stringify(json)).byteLength > 1_048_576)
      return;
    if (drafts.editors.size >= 20)
      drafts.editors.delete(drafts.editors.keys().next().value!);
    drafts.editors.set(sessionKey, {
      source: editor.state.doc.toString(),
      json,
      scroll: layout.current?.scrollTop ?? previousScroll.current,
    });
  });
  useEffect(() => {
    const configuration = {
      doc: initial.current.value,
      selection: { anchor: initial.current.value.length },
      extensions: [
        history(),
        drawSelection(),
        commentMarks,
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, completeHTMLTags: false }),
        syntaxHighlighting(highlighting),
        compartments.current.mode.of(liveMarkdown),
        compartments.current.editable.of([]),
        compartments.current.writing.of([writingField, writingActiveField]),
        editorPlaceholder(initial.current.placeholder ?? "Start writing…"),
        EditorView.contentAttributes.of({
          id,
          "aria-label": "What should stay with you?",
          "data-focus-key": "note-editor",
          "aria-describedby": `${id}-help`,
          spellcheck: "true",
          autocapitalize: "sentences",
        }),
        keymap.of([
          { key: "Mod-Shift-z", run: redo, preventDefault: true },
          { key: "Mod-b", run: (view) => wrapSelection(view, "**") },
          { key: "Mod-i", run: (view) => wrapSelection(view, "_") },
          {
            key: "Mod-k",
            run: (editor) => openLinkFromKey(editor),
          },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) queueTracking("cursor");
          if (update.docChanged) {
            observeProofing(update);
            change.current(
              update.state.doc.toString(),
              update.transactions.some(
                (transaction) =>
                  transaction.isUserEvent("input.task") ||
                  (reading.current &&
                    (transaction.isUserEvent("undo") ||
                      transaction.isUserEvent("redo"))),
              ),
            );
          }
          const next = {
            undo: undoDepth(update.state) > 0,
            redo: redoDepth(update.state) > 0,
          };
          setHistoryState((current) =>
            current.undo === next.undo && current.redo === next.redo
              ? current
              : next,
          );
        }),
      ],
    };
    const retained = initialSessionKey.current
      ? drafts?.editors.get(initialSessionKey.current)
      : undefined;
    const matching = retained?.source === initial.current.value;
    if (retained && !matching)
      drafts?.editors.delete(initialSessionKey.current!);
    if (matching) previousScroll.current = retained.scroll;
    const state = matching
      ? EditorState.fromJSON(retained.json, configuration, {
          history: historyField,
        })
      : EditorState.create(configuration);
    const editor = new EditorView({ parent: host.current!, state });
    setHistoryState({ undo: undoDepth(state) > 0, redo: redoDepth(state) > 0 });
    view.current = editor;
    setProofingView(editor);
    return () => {
      rememberEditor(editor);
      editor.destroy();
      view.current = null;
      setProofingView(null);
    };
  }, [id, drafts]);
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== documentValue) {
      editor.dispatch({
        changes: {
          from: 0,
          to: editor.state.doc.length,
          insert: documentValue,
        },
        annotations: Transaction.addToHistory.of(false),
      });
    }
  }, [documentValue]);
  useEffect(() => {
    view.current?.dispatch({
      effects: [
        compartments.current.mode.reconfigure(
          mode === "live" ? liveMarkdown : [],
        ),
        compartments.current.editable.reconfigure([
          EditorState.readOnly.of(disabled),
          EditorView.editable.of(!disabled),
        ]),
      ],
    });
    view.current?.requestMeasure();
  }, [mode, disabled, fullPage]);
  useEffect(() => {
    if (!preview) view.current?.focus();
  }, [preview]);
  useLayoutEffect(() => {
    const element = layout.current;
    if (!element) return;
    const key = `${presentation}:${preview ? "preview" : "edit"}`;
    element.scrollTop =
      scrollPositions.current.get(key) ?? previousScroll.current;
    const remember = () => {
      scrollPositions.current.set(key, element.scrollTop);
      previousScroll.current = element.scrollTop;
    };
    element.addEventListener("scroll", remember);
    return () => element.removeEventListener("scroll", remember);
  }, [preview, presentation]);
  function trackHeading(source: "cursor" | "scroll" = "cursor") {
    let current = 0;
    if (preview && layout.current) {
      const top = layout.current.getBoundingClientRect().top;
      layout.current
        .querySelectorAll<HTMLElement>(".editor-preview [data-section-id]")
        .forEach((heading, index) => {
          if (heading.getBoundingClientRect().top <= top + 48) current = index;
        });
    } else {
      const editor = view.current;
      const position =
        source === "scroll" && editor && layout.current
          ? editor.lineBlockAtHeight(
              Math.max(
                0,
                layout.current.getBoundingClientRect().top +
                  48 -
                  editor.documentTop,
              ),
            ).from
          : (editor?.state.selection.main.head ?? 0);
      headings.forEach((heading, index) => {
        if (heading.from <= position) current = index;
      });
    }
    const element = layout.current;
    if (
      source === "scroll" &&
      element &&
      element.scrollHeight > element.clientHeight &&
      element.scrollTop + element.clientHeight >= element.scrollHeight - 2
    )
      current = Math.max(0, headings.length - 1);
    setActiveHeading(current);
  }
  useEffect(() => {
    const element = layout.current;
    const track = () => queueTracking();
    element?.addEventListener("scroll", track, { passive: true });
    window.addEventListener("resize", track);
    queueTracking(preview ? "scroll" : "cursor");
    return () => {
      element?.removeEventListener("scroll", track);
      window.removeEventListener("resize", track);
      cancelAnimationFrame(trackingFrame.current);
    };
  }, [preview, documentValue]);
  function openOutline() {
    trackHeading();
    setOutline(true);
  }
  useWorkspaceCommands([workspaceCommand("note-outline", openOutline)], root);
  function jump(heading: NoteHeading) {
    if (preview) {
      const target = [
        ...(layout.current?.querySelectorAll<HTMLElement>(
          ".editor-preview [data-section-id]",
        ) ?? []),
      ].find((element) => element.dataset.sectionId === heading.id);
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
      }
    } else if (view.current) {
      view.current.dispatch({
        selection: { anchor: heading.from },
        effects: EditorView.scrollIntoView(heading.from, { y: "start" }),
      });
      view.current.focus();
    }
  }
  const appliedHash = useRef("");
  const followHash = useEffectEvent(() => {
    if (!noteId || !location.pathname.includes(`/memories/${noteId}`)) return;
    const hash = headingFromHash(location.hash);
    if (!hash) {
      appliedHash.current = "";
      return;
    }
    const key = `${noteId}:${hash}:${preview}`;
    const target = headings.find((heading) => heading.id === hash);
    if (target && appliedHash.current !== key) {
      appliedHash.current = key;
      jump(target);
    }
  });
  useEffect(() => {
    const frame = requestAnimationFrame(() => followHash());
    const follow = () => {
      appliedHash.current = "";
      followHash();
    };
    window.addEventListener("hashchange", follow);
    window.addEventListener("popstate", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", follow);
      window.removeEventListener("popstate", follow);
    };
  }, [noteId, preview, documentValue]);
  function command(run: (editor: EditorView) => unknown) {
    if (view.current && !disabled) {
      run(view.current);
      if (!preview) view.current.focus();
    }
  }
  function formatButton(
    { name, icon: Icon, run, reading }: (typeof formattingActions)[number],
    menu = false,
  ) {
    return (
      <button
        key={name}
        type="button"
        className={menu ? undefined : "app-icon"}
        aria-label={name}
        title={name}
        disabled={
          disabled ||
          (preview && !reading) ||
          (name === "Undo" && !historyState.undo) ||
          (name === "Redo" && !historyState.redo)
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => command(run)}
      >
        <Icon size={16} aria-hidden="true" />
        {menu && name}
      </button>
    );
  }
  const actions = [
    ...formattingActions,
    { name: "Link", icon: LinkIcon, run: openLink },
    {
      name: "Link a section",
      icon: ListTree,
      run: (editor: EditorView) => openLink(editor, true),
    },
  ];
  function insertLink(markdown: string) {
    const editor = view.current;
    if (
      !linkDraft ||
      !editor ||
      editor !== linkDraft.editor ||
      disabled ||
      preview ||
      editor.state.readOnly ||
      editor.state.doc !== linkDraft.doc ||
      noteId !== linkDraft.noteId ||
      media?.version !== linkDraft.version
    )
      throw new Error(
        "The note changed. Close and reopen the dialog before applying this edit.",
      );
    const { from, to } = linkDraft;
    const before = editor.state.doc.sliceString(0, from);
    const after = editor.state.doc.sliceString(to);
    let insert = markdown;
    if (linkDraft.section) {
      const source = editor.state.doc.toString();
      const splitsSelectionBoundary = (node: Nodes) => {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        return (
          start !== undefined &&
          end !== undefined &&
          ((start < from && from < end) || (start < to && to < end))
        );
      };
      const blocks = parseNoteMarkdown(source).children;
      if (
        blocks.some((block) =>
          block.type === "paragraph"
            ? block.children.some(
                (child) =>
                  child.type !== "text" && splitsSelectionBoundary(child),
              )
            : splitsSelectionBoundary(block),
        )
      )
        throw new Error(
          "Place the cursor outside the formatted block and try again.",
        );
      const prefix =
        before && !before.endsWith("\n\n")
          ? before.endsWith("\n")
            ? "\n"
            : "\n\n"
          : "";
      const suffix =
        after && !after.startsWith("\n\n")
          ? after.startsWith("\n")
            ? "\n"
            : "\n\n"
          : "";
      insert = prefix + markdown + suffix;
    }
    if (before.length + insert.length + after.length > NOTE_CONTENT_MAX)
      throw new Error("Shorten the note before inserting this link.");
    if (
      linkDraft.section &&
      !parseNoteMarkdown(before + insert + after).children.some(
        (block) =>
          block.type === "paragraph" &&
          block.position?.start.offset === from + insert.indexOf(markdown) &&
          block.children.length === 1 &&
          block.children[0].type === "link",
      )
    )
      throw new Error(
        "Place the cursor outside the formatted block and try again.",
      );
    editor.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      annotations: isolateHistory.of("full"),
      userEvent: "input.link",
    });
  }
  function focusAfterLink() {
    if (view.current === linkDraft?.editor && root.current?.isConnected)
      view.current?.focus();
  }
  return (
    <div
      ref={root}
      className={`markdown-editor live-editor${fullPage ? " page-writing" : ""}`}
      data-mode={mode}
      onPaste={(event) => {
        const file = Array.from(event.clipboardData.files).find((file) =>
          file.type.startsWith("image/"),
        );
        if (file) {
          event.preventDefault();
          void insertImage(file);
        }
      }}
      onKeyDown={(event) => {
        if (!preview || !isActiveSurface(host.current)) return;
        const run = matchesShortcut(event.nativeEvent, shortcuts.undo)
          ? undo
          : matchesShortcut(event.nativeEvent, shortcuts.redo)
            ? redo
            : undefined;
        if (run) {
          event.preventDefault();
          command(run);
        }
      }}
    >
      <div className="editor-heading">
        <div
          className="editor-modes"
          title={`Edit / preview (${shortcutHint(shortcuts.mode)})`}
        >
          <SegmentedControl
            label="Editor mode"
            value={mode}
            focusKey="note-mode"
            onChange={(next) => {
              if (next !== "preview") setWritingMode(next);
              onPreviewChange?.(next === "preview");
            }}
            options={[
              { value: "live", label: "Write" },
              { value: "source", label: "Markdown" },
              { value: "preview", label: "Preview" },
            ]}
          />
        </div>
        <div
          className="editor-tools"
          role="group"
          aria-label="Markdown formatting"
        >
          {actions.map((action) => formatButton(action))}
        </div>
        <span className="editor-format-menu">
          <ActionMenu label="Formatting" icon={<Type size={18} />}>
            {actions.map((action) => formatButton(action, true))}
          </ActionMenu>
        </span>
        <IconButton
          label="Note outline"
          className="editor-outline-toggle"
          aria-expanded={outline}
          onClick={openOutline}
        >
          <ListTree size={17} />
        </IconButton>
        {commentNote && (
          <NoteComments
            key={commentNote.id}
            launcher={commentLauncher}
            noteId={commentNote.id}
            projectId={commentNote.projectId}
            version={commentNote.version}
            source={commentNote.source}
            ready={commentNote.ready && !disabled}
            editor={proofingView}
            preview={preview}
            openEditor={() => onPreviewChange?.(false)}
          />
        )}
        <IconButton
          label="Spelling and grammar"
          className="editor-proofing-toggle"
          aria-haspopup="dialog"
          aria-expanded={proofing.listOpen}
          aria-description={
            proofing.status === "off"
              ? "Writing checks paused"
              : proofing.status === "checking"
                ? "Checking spelling and grammar"
                : proofing.status === "unavailable"
                  ? "Writing checks unavailable"
                  : proofing.status === "idle"
                    ? "Ready to check"
                    : `${proofing.issues.length} suggestions found`
          }
          onClick={() => {
            proofing.selectIssue(null);
            proofing.setListOpen(true);
            if (proofing.status === "idle") void proofing.checkNow();
          }}
        >
          <SpellCheck size={17} />
          <span className="editor-proofing-count" aria-hidden="true">
            {proofing.issues.length > 99 ? "99+" : proofing.issues.length || ""}
          </span>
        </IconButton>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void insertImage(file);
          }}
        />
        <RecordingControl
          onImage={() => fileInput.current?.click()}
          statusTarget={recordingStatus}
          key={media?.noteId ?? "unsaved"}
          disabled={!upload || uploading || disabled}
          onFile={(file) => void insertImage(file)}
        />
      </div>
      <div ref={setRecordingStatus} />
      {uploading && (
        <div className="media-feedback" role="status">
          Uploading image…{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => uploadWork.current?.abort()}
          >
            Cancel
          </button>
        </div>
      )}
      {uploadError && (
        <div className="media-feedback" role="alert">
          {uploadError}{" "}
          {retryFile && (
            <button
              type="button"
              className="text-button"
              disabled={!upload}
              onClick={() => void insertImage(retryFile)}
            >
              Retry
            </button>
          )}
        </div>
      )}
      <div className="editor-surface">
        <div className="writing-with-outline" data-pinned={pinned || undefined}>
          <div ref={layout} className="writing-layout" tabIndex={-1}>
            <div className="writing-paper">
              <div
                ref={host}
                hidden={mode === "preview"}
                className="codemirror-host"
              />
              {mode === "preview" && speechReady && media?.version && (
                <ReadAloud
                  key={`${media.noteId}:${media.version}`}
                  noteId={media.noteId}
                  version={media.version}
                />
              )}
              {mode === "preview" && (
                <div
                  className="editor-preview reader-copy"
                  aria-label="Markdown preview"
                >
                  {value ? (
                    <Markdown
                      liveSections
                      headings={previewHeadings}
                      media={media}
                      onUseTranscript={
                        disabled
                          ? undefined
                          : (text) => {
                              const editor = view.current;
                              if (!editor || editor.state.readOnly) return;
                              if (
                                editor.state.doc.length + text.length + 2 >
                                NOTE_CONTENT_MAX
                              ) {
                                setUploadError(
                                  "Shorten the note before inserting the transcript.",
                                );
                                return;
                              }
                              editor.dispatch({
                                changes: {
                                  from: editor.state.doc.length,
                                  insert: `\n\n${text}`,
                                },
                                annotations: isolateHistory.of("full"),
                                userEvent: "input.transcript",
                              });
                            }
                      }
                      onImageDrag={
                        disabled
                          ? undefined
                          : (event, from, to) => {
                              drag.current = {
                                from,
                                to,
                                source: value.slice(from, to),
                              };
                              event.dataTransfer.setData(
                                "application/x-grove-media",
                                dragToken,
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }
                      }
                      onImageMove={(from, to, direction) => {
                        const previous = value.lastIndexOf(
                          "\n\n",
                          Math.max(0, from - 3),
                        );
                        const target =
                          direction === "up"
                            ? previous < 0
                              ? 0
                              : previous + 2
                            : value.indexOf("\n\n", to + 2);
                        moveImage(from, to, target < 0 ? value.length : target);
                      }}
                      disabled={disabled}
                      onToggleTask={(offset, checked) => {
                        const editor = view.current;
                        // CodeMirror uses LF positions, including notes imported with CRLF.
                        if (
                          !editor ||
                          disabled ||
                          editor.state.readOnly ||
                          editor.state.doc.toString() !== documentValue
                        )
                          return;
                        const position = value
                          .slice(0, offset)
                          .replace(/\r\n?/g, "\n").length;
                        const marker = editor.state.sliceDoc(
                          position - 1,
                          position + 2,
                        );
                        if (
                          !/^\[[ xX]\]$/.test(marker) ||
                          (marker[1].toLowerCase() === "x") === checked
                        )
                          return;
                        editor.dispatch({
                          changes: {
                            from: position,
                            to: position + 1,
                            insert: checked ? "x" : " ",
                          },
                          annotations: isolateHistory.of("full"),
                          userEvent: "input.task",
                        });
                      }}
                    >
                      {value}
                    </Markdown>
                  ) : (
                    <p className="text-muted">
                      Your formatted note will appear here.
                    </p>
                  )}
                </div>
              )}
              {children}
            </div>
          </div>
          <NoteContextMenu
            addComment={
              commentNote?.ready
                ? (range) => commentLauncher.current?.add(range)
                : undefined
            }
            editor={view}
            surface={layout}
            value={value}
            preview={preview}
            mode={mode}
            disabled={disabled}
            noteId={noteId}
            media={media}
            edit={() => {
              setWritingMode("source");
              onPreviewChange?.(false);
              requestAnimationFrame(() => view.current?.focus());
            }}
            addImage={
              upload && !uploading
                ? () => fileInput.current?.click()
                : undefined
            }
          />
          {pinned && (
            <aside className="pinned-outline" aria-label="Pinned note outline">
              <NoteOutline
                headings={headings}
                active={activeHeading}
                noteId={noteId}
                pinned={pinned}
                togglePin={togglePin}
                jump={jump}
              />
            </aside>
          )}
        </div>
        {linkDraft?.section ? (
          <SectionPicker
            destination={noteId}
            apply={insertLink}
            close={() => setLinkDraft(null)}
            onDismissed={focusAfterLink}
          />
        ) : (
          linkDraft && (
            <LinkEditor
              initial={linkDraft}
              close={() => setLinkDraft(null)}
              onDismissed={focusAfterLink}
              apply={insertLink}
            />
          )
        )}
        {outline && (
          <InspectorDialog
            title="Note outline"
            close={() => setOutline(false)}
            onDismissed={() => {
              const heading = pendingJump.current;
              pendingJump.current = null;
              if (heading && root.current?.isConnected) jump(heading);
            }}
          >
            <NoteOutline
              compact
              headings={headings}
              active={activeHeading}
              noteId={noteId}
              pinned={pinned}
              togglePin={togglePin}
              jump={(heading) => {
                pendingJump.current = heading;
                setOutline(false);
              }}
            />
          </InspectorDialog>
        )}
        <div className="editor-footer" id={`${id}-help`}>
          <span>
            {mode === "live"
              ? "Live Markdown · select text to format"
              : mode === "source"
                ? "Markdown source"
                : "Reading preview"}
          </span>
          {mode !== "preview" && !disabled && (
            <span className="editor-writing">
              <WritingStatusButton
                status={proofing.status}
                count={proofing.issues.length}
                onOpen={() => proofing.setListOpen(true)}
                onRetry={() => proofing.checkNow()}
              />
              {proofing.enhanced && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void proofing.checkEnhanced()}
                >
                  Check paragraph
                </button>
              )}
              {proofing.enhanced && proofing.enhancedStatus && (
                <span role="status" className="grove-writing-status">
                  {proofing.enhancedStatus}
                </span>
              )}
              {!proofing.settings.automatic && proofing.status !== "off" && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => proofing.checkNow()}
                >
                  Check writing
                </button>
              )}
            </span>
          )}
          <span>
            {value.trim()
              ? value.trim().split(/\s+/).length.toLocaleString()
              : 0}{" "}
            words · {value.length.toLocaleString()} /{" "}
            {NOTE_CONTENT_MAX.toLocaleString()}
          </span>
        </div>
      </div>
      {proofing.selected && proofingView && !proofing.listOpen && (
        <WritingIssueCard
          view={proofingView}
          issue={proofing.selected}
          alternatives={proofing.alternatives}
          notice={proofing.notice}
          onApply={(replacement) =>
            proofing.applyReplacement(proofing.selected!, replacement)
          }
          onIgnore={() =>
            proofing.selected &&
            proofing.ignoreIssue(proofing.selected) &&
            proofingView.focus()
          }
          wordPending={proofing.wordPending}
          onAddWord={() =>
            proofing.selected && proofing.addWord(proofing.selected.original)
          }
          onClose={(restore) => {
            proofing.selectIssue(null);
            if (restore) proofingView?.focus();
          }}
          onAllIssues={() => {
            proofingView.focus();
            proofing.selectIssue(null);
            proofing.setListOpen(true);
          }}
        />
      )}
      {proofing.listOpen && (
        <WritingSuggestions
          proofing={proofing}
          view={proofingView}
          readOnly={preview || disabled}
        />
      )}
      {limit && (
        <p role="alert" className="app-error">
          This draft exceeds the {NOTE_CONTENT_MAX.toLocaleString()}-character
          save limit. Shorten it to save, or use Export to keep a copy of all
          your writing.
        </p>
      )}
    </div>
  );
}

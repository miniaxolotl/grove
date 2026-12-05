import {
  mapIgnoredIssues,
  eligibleEditor,
  type WritingIssue,
  type WritingResult,
  type WritingSettings,
} from "./core.ts";
import { isWritingEditor, editorMetadata } from "./editor.ts";
import { WritingAdapter, type EditorSnapshot } from "./adapter.ts";
import { copyWritingChoice, copyText } from "./clipboard.ts";
import {
  WritingToolsController,
  type WritingToolTransport,
} from "./tools-controller.ts";
import { PROOFING_CONTENT_MAX } from "@lib/shared/limits";
import { resolveWritingLocale } from "@lib/shared/writing-locales";
import { mergeEnhanced } from "./enhanced.ts";
import { placeWritingOverlay } from "@lib/shared/writing-ui";
import { writingShadowStyles } from "./styles.ts";
import {
  WritingReview,
  reviewStyle,
  reviewSummary,
  reviewActionSchema,
  type ReviewState,
  type ReviewAction,
} from "./review.ts";

const style = `${reviewStyle}
.mirror{position:fixed;pointer-events:none;overflow:hidden;color:transparent;z-index:2147483645}.text{white-space:pre-wrap;overflow-wrap:break-word;color:transparent}
mark{color:transparent;background:transparent;text-decoration:underline wavy light-dark(#b42318,#ffb4ab);text-underline-offset:3px}mark.grammar{text-decoration-style:dotted;text-decoration-color:light-dark(#9a4d00,#ffd08a)}
mark[data-active=true]{text-decoration-thickness:2px}
.card{position:fixed;z-index:2147483647;width:min(340px,calc(100vw - 24px));max-height:min(420px,calc(100dvh - 24px));padding:14px;border:1px solid light-dark(#dce2dc,#465446);border-radius:8px;background:light-dark(#fff,#222624);color:light-dark(#212722,#edf2e8);box-shadow:0 4px 16px #15251b20;overflow:hidden;display:flex;flex-direction:column}
.badge{--ink:light-dark(#697369,#b5c3b4);--fill:light-dark(#f4f5f4,#2b302c);position:fixed;z-index:2147483646;display:flex;gap:4px;align-items:center;justify-content:center;min-width:28px;min-height:28px;padding:0 7px;border:0;border-radius:5px;background:var(--fill);color:var(--ink);font:500 13px/18px system-ui,sans-serif;cursor:pointer;font-variant-numeric:tabular-nums}
.badge-count{font-weight:600;min-width:1ch;text-align:center}.badge-icon{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.badge[data-kind=spelling]{--ink:light-dark(#b42318,#ffb4ab);--fill:light-dark(#faf0ef,#352b2a)}.badge[data-kind=grammar]{--ink:light-dark(#9a4d00,#ffd08a);--fill:light-dark(#f8f3ed,#352f27)}.badge[data-kind=clean]{--ink:light-dark(#24633b,#b6d5ad);--fill:light-dark(#f0f4f1,#29322c)}
.badge:hover,.badge[aria-expanded=true]{background:color-mix(in srgb,var(--ink) 7%,var(--fill))}.badge:active{background:color-mix(in srgb,var(--ink) 12%,var(--fill))}.badge:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
@media(pointer:coarse){.badge{min-width:44px;min-height:44px}}
@media(forced-colors:active){mark{color:transparent;text-decoration-color:Mark}.badge{border:1px solid ButtonText}.card{border-color:CanvasText}}
`;

// Lucide SpellCheck, Type, Check and Pause. Notices ship in lucide-LICENSE.txt.
const badgeIcons = {
  spelling: [
    ["path", { d: "m20 15-5.5 5.5L12 18" }],
    ["path", { d: "m4 16 6-12 5.115 10.23" }],
    ["path", { d: "M6 12h8" }],
  ],
  grammar: [
    ["path", { d: "M12 4v16" }],
    ["path", { d: "M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2" }],
    ["path", { d: "M9 20h6" }],
  ],
  clean: [["path", { d: "M20 6 9 17l-5-5" }]],
  paused: [
    ["rect", { x: "14", y: "3", width: "5", height: "18", rx: "1" }],
    ["rect", { x: "5", y: "3", width: "5", height: "18", rx: "1" }],
  ],
} as const;

/** One focused editor. Checking, presentation and field pause have separate lifecycles. */
export class WritingController {
  readonly editorId = crypto.randomUUID();
  private host = document.createElement("div");
  private shadow = this.host.attachShadow({ mode: "open" });
  private mirror = document.createElement("div");
  private text = document.createElement("div");
  private card = document.createElement("section");
  private badge = document.createElement("button");
  private count = document.createElement("span");
  private badgeIcon = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  private reviewView: WritingReview;
  private adapter: WritingAdapter;
  private snapshot: EditorSnapshot | undefined;
  private result: WritingResult | null = null;
  private ignored = new Map<string, WritingIssue>();
  private previousText = "";
  private locale?: WritingSettings["locale"];
  private pending: Promise<WritingResult> | undefined;
  private enhancedRequest: AbortController | undefined;
  private epoch = 0;
  private phase: ReviewState["phase"] = "idle";
  private paused = false;
  private compact = false;
  private feedback = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private composing = false;
  private frame: number | undefined;
  private events = new AbortController();
  private observer: MutationObserver;
  private resize: ResizeObserver;
  private tools: WritingToolsController | undefined;
  private highlights = `grove-writing-${this.editorId}`;
  private highlightSheet: CSSStyleSheet | undefined;
  private placement:
    | { key: string; left: number; top: number; width: number; height: number }
    | undefined;
  private returnTo: HTMLElement;
  private pendingWord: string | undefined;
  private quickReview = false;
  private reviewSelection: { from: number; to: number } | null = null;
  constructor(
    private editor: HTMLElement,
    private options: {
      settings: () => WritingSettings;
      check: (text: string) => Promise<WritingResult>;
      enhanced?: (
        text: string,
        at: number,
        revision: number,
        mode: "manual" | "automatic",
        signal: AbortSignal,
      ) => Promise<{
        issues: WritingIssue[];
        notice: string;
        checked?: boolean;
      }>;
      addWord: (word: string) => Promise<void>;
      status: (result: WritingResult | null, error?: string) => void;
      tools?: WritingToolTransport;
      feedback?: (message: string) => void;
      indicator?: boolean;
      changed?: () => void;
      settingsAction?: () => void;
      sidebarAction?: () => void;
    },
  ) {
    this.adapter = new WritingAdapter(editor);
    this.returnTo = editor;
    this.host.dataset.groveWritingUi = "true";
    writingShadowStyles(this.shadow, style);
    this.mirror.className = "mirror";
    this.mirror.setAttribute("aria-hidden", "true");
    this.text.className = "text";
    this.mirror.append(this.text);
    this.card.className = "card";
    this.card.hidden = true;
    this.card.id = `review-${this.editorId}`;
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-label", "Writing suggestions");
    this.reviewView = new WritingReview({
      action: (action) => {
        void this.action(action);
      },
      close: () => this.close(),
      settings: options.settingsAction,
      sidebar: options.sidebarAction,
      reveal: (issue) => this.reveal(issue),
    });
    this.card.append(this.reviewView.element);
    this.badge.type = "button";
    this.badge.dataset.groveWritingUi = "true";
    this.badge.className = "badge";
    this.badge.hidden = true;
    this.badge.setAttribute("aria-haspopup", "dialog");
    this.badge.setAttribute("aria-controls", this.card.id);
    this.badge.setAttribute("aria-expanded", "false");
    this.count.className = "badge-count";
    this.badgeIcon.setAttribute("class", "badge-icon");
    this.badgeIcon.setAttribute("viewBox", "0 0 24 24");
    this.badgeIcon.setAttribute("aria-hidden", "true");
    this.badgeIcon.setAttribute("focusable", "false");
    this.badge.append(this.badgeIcon, this.count);
    this.badge.addEventListener("click", (event) => {
      if (event.isTrusted) this.reviewOpen();
    });
    this.shadow.append(this.mirror, this.badge, this.card);
    document.body.append(this.host);
    const event = { signal: this.events.signal };
    editor.addEventListener(
      "input",
      () => {
        this.compact = true;
        this.changed();
      },
      event,
    );
    editor.addEventListener(
      "compositionstart",
      () => {
        this.compact = true;
        this.composing = true;
        this.invalidate();
      },
      event,
    );
    editor.addEventListener(
      "compositionend",
      () => {
        this.composing = false;
        this.changed();
      },
      event,
    );
    editor.addEventListener(
      "focus",
      () => {
        if (options.settings().automatic && !this.paused) this.changed();
      },
      event,
    );
    editor.addEventListener(
      "click",
      (click) => {
        if (
          !click.isTrusted ||
          click.button !== 0 ||
          click.detail > 2 ||
          this.composing ||
          !this.allowed()
        )
          return;
        if (
          this.result &&
          this.snapshot &&
          this.snapshot.text === this.adapter.read().text
        ) {
          const at = this.adapter.selection(this.snapshot);
          if (at && (at.from === at.to || click.detail === 2)) {
            const issue = this.issues().find((i) => {
              if (at.from > i.to || at.to < i.from) return false;
              const range =
                this.snapshot?.range(i.from, i.to) ??
                this.text.querySelector(
                  `mark[data-issue="${CSS.escape(i.id)}"]`,
                );
              return (
                range &&
                [...range.getClientRects()].some(
                  (r) =>
                    click.clientX >= r.left &&
                    click.clientX < r.right &&
                    click.clientY >= r.top &&
                    click.clientY < r.bottom,
                )
              );
            });
            if (issue) {
              this.reviewOpen(issue);
              return;
            }
          }
        }
        if (click.detail === 2) this.tools?.openSelectedWord();
      },
      event,
    );
    editor.addEventListener(
      "keydown",
      (event) => {
        if (event.altKey && event.key === "Enter" && !event.isComposing) {
          const control = this.adapter.control;
          if (
            !this.tools ||
            !control ||
            control.selectionStart === control.selectionEnd ||
            !options.settings().aiRewrites ||
            !options.tools?.availability().available ||
            !options.tools.availability().authorized ||
            !eligibleEditor(editorMetadata(editor))
          ) {
            event.preventDefault();
            this.reviewOpen();
          }
        }
        if (event.key === "Escape") this.close(false);
      },
      event,
    );
    this.card.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        const focused = this.shadow.activeElement as HTMLElement | null;
        const open =
          focused?.closest<HTMLDetailsElement>("details[open]") ??
          [
            ...this.card.querySelectorAll<HTMLDetailsElement>("details[open]"),
          ].at(-1);
        if (open) {
          open.open = false;
          open.querySelector("summary")?.focus();
        } else this.close();
      },
      event,
    );
    this.card.addEventListener(
      "focusout",
      (focus) => {
        const next = focus.relatedTarget;
        if (
          next instanceof Node &&
          !this.shadow.contains(next) &&
          !this.editor.contains(next)
        )
          this.close(false);
      },
      event,
    );
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.composedPath().includes(this.host)) this.close(false);
      },
      event,
    );
    editor.addEventListener("scroll", () => this.schedulePosition(), event);
    window.addEventListener("resize", () => this.schedulePosition(), event);
    window.visualViewport?.addEventListener(
      "resize",
      () => this.schedulePosition(),
      event,
    );
    window.visualViewport?.addEventListener(
      "scroll",
      () => this.schedulePosition(),
      event,
    );
    document.addEventListener("scroll", () => this.schedulePosition(), {
      ...event,
      capture: true,
      passive: true,
    });
    this.observer = new MutationObserver(() => {
      if (!this.allowed()) this.placement = undefined;
      if (!this.eligible()) this.invalidate();
      else if (
        this.allowed() &&
        !this.adapter.control &&
        (this.snapshot?.text ?? this.previousText) !== this.adapter.read().text
      )
        this.changed();
      else this.schedulePosition();
    });
    this.observer.observe(editor, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "spellcheck",
        "contenteditable",
        "aria-label",
        "aria-labelledby",
        "autocomplete",
        "type",
        "hidden",
        "aria-hidden",
        "style",
        "class",
        "role",
        "inert",
        "readonly",
        "disabled",
        "aria-readonly",
        "aria-disabled",
        "name",
        "id",
      ],
    });
    this.resize = new ResizeObserver(() => this.schedulePosition());
    this.resize.observe(editor);
    this.resize.observe(this.card);
    // New local adapters do not silently expand the consented AI selection surface.
    if (options.tools && editor instanceof HTMLTextAreaElement)
      this.tools = new WritingToolsController(
        editor,
        () => ({ ...options.settings(), enabled: this.allowed() }),
        options.tools,
        () => this.close(false),
        options.feedback,
      );
    this.emit();
  }
  private eligible() {
    return this.options.settings().enabled && isWritingEditor(this.editor);
  }
  private allowed() {
    return !this.paused && this.eligible() && !this.events.signal.aborted;
  }
  private issues() {
    return (this.result?.issues ?? []).filter(
      (issue) =>
        !this.ignored.has(`${issue.rule}:${issue.from}:${issue.original}`),
    );
  }
  state(): ReviewState | null {
    if (!this.eligible() || this.events.signal.aborted) return null;
    const settings = this.options.settings();
    return {
      editorId: this.editorId,
      revision: this.epoch,
      phase: this.paused
        ? "paused"
        : !settings.spelling && !settings.grammar
          ? "disabled"
          : this.phase,
      spelling: settings.spelling,
      grammar: settings.grammar,
      spellingOnly: !resolveWritingLocale(settings.locale)?.localGrammar,
      locale: settings.locale,
      complete: !!this.result?.complete,
      canApply: !!this.adapter.control || !!this.snapshot?.complete,
      issues:
        this.phase === "ready"
          ? this.issues().map((issue) => ({
              ...issue,
              ...this.context(issue),
            }))
          : [],
      ...(this.feedback ? { feedback: this.feedback } : {}),
      ...(this.pendingWord ? { pendingWord: this.pendingWord } : {}),
    };
  }
  private context(issue: WritingIssue) {
    const text = this.snapshot?.text ?? "";
    let before = text.slice(Math.max(0, issue.from - 24), issue.from);
    let after = text.slice(issue.to, issue.to + 24);
    if (issue.from > 24) before = "…" + before.replace(/^\S*\s?/, "");
    if (issue.to + 24 < text.length) after = after.replace(/\S*$/, "") + "…";
    return { before, after };
  }
  private emit(error?: string) {
    const state = this.state();
    this.options.status(
      this.result && state?.phase === "ready"
        ? { ...this.result, issues: this.issues() }
        : null,
      error,
    );
    this.reviewView.set(state);
    this.badge.hidden = !this.options.indicator || !state;
    if (state) {
      const ready = state.phase === "ready",
        count = state.issues.length;
      this.count.textContent = ready
        ? count
          ? `${Math.min(count, 99)}${count > 99 || !state.complete ? "+" : ""}`
          : state.complete
            ? "0"
            : "◐"
        : state.phase === "paused"
          ? "⏻"
          : state.phase === "checking"
            ? "…"
            : state.phase === "failed"
              ? "!"
              : "–";
      const spelling = state.issues.filter(
          (issue) => issue.rule === "spelling",
        ).length,
        grammar = count - spelling;
      // A tie consistently favours spelling. Partial findings retain their +;
      // a partial zero never becomes a green success.
      const kind = !ready
        ? "neutral"
        : count
          ? spelling >= grammar
            ? "spelling"
            : "grammar"
          : state.complete
            ? "clean"
            : "neutral";
      this.badge.dataset.kind = kind;
      const icon =
        state.phase === "paused" || state.phase === "disabled"
          ? "paused"
          : kind === "neutral"
            ? undefined
            : kind;
      this.badgeIcon.style.display = icon ? "" : "none";
      this.count.hidden = !!icon && (!ready || !count);
      if (icon && this.badgeIcon.dataset.icon !== icon) {
        this.badgeIcon.dataset.icon = icon;
        this.badgeIcon.replaceChildren(
          ...badgeIcons[icon].map(([tag, attributes]) => {
            const shape = document.createElementNS(
              "http://www.w3.org/2000/svg",
              tag,
            );
            for (const [name, value] of Object.entries(attributes))
              shape.setAttribute(name, value);
            return shape;
          }),
        );
      }
      const label = `${reviewSummary(state)}. ${spelling} spelling, ${grammar} grammar.${ready && !state.complete ? " More text is unchecked." : ""} Review this field.`;
      this.badge.title = label;
      this.badge.setAttribute("aria-label", label);
      this.badge.classList.toggle("compact", this.compact);
    }
    this.schedulePosition();
    this.options.changed?.();
  }
  private invalidate() {
    this.enhancedRequest?.abort();
    this.enhancedRequest = undefined;
    this.epoch++;
    clearTimeout(this.timer);
    this.result = null;
    this.snapshot = undefined;
    this.text.textContent = this.allowed() ? this.previousText + "\n" : "";
    this.clearHighlights();
    this.close(false);
    this.phase = "idle";
    this.feedback = "";
    this.emit();
  }
  private changed() {
    this.placement = undefined;
    if (
      this.allowed() &&
      (this.options.settings().spelling || this.options.settings().grammar)
    ) {
      const text = this.adapter.read().text.slice(0, PROOFING_CONTENT_MAX);
      if (this.ignored.size)
        this.ignored = new Map(
          mapIgnoredIssues(this.previousText, text, [
            ...this.ignored.values(),
          ]).map((issue) => [
            `${issue.rule}:${issue.from}:${issue.original}`,
            issue,
          ]),
        );
      this.previousText = text;
    } else {
      this.ignored.clear();
      this.previousText = "";
    }
    this.invalidate();
    if (this.allowed() && !this.composing && this.options.settings().automatic)
      this.timer = setTimeout(() => {
        void this.check(true);
      }, 350);
  }
  refresh() {
    if (this.locale !== this.options.settings().locale) {
      this.locale = this.options.settings().locale;
      this.ignored.clear();
    }
    this.tools?.refresh();
    this.changed();
  }
  refreshTools() {
    this.tools?.refresh();
  }
  async check(automatic = false, { localOnly = false } = {}) {
    this.invalidate();
    if (!this.allowed() || this.composing) return;
    const epoch = this.epoch;
    if (this.pending) await this.pending.catch(() => undefined);
    if (epoch !== this.epoch || !this.allowed() || this.composing) return;
    const settings = this.options.settings();
    if (!settings.spelling && !settings.grammar) return;
    const localEnabled =
      settings.spelling ||
      (settings.grammar &&
        !!resolveWritingLocale(settings.locale)?.localGrammar);
    const snapshot = this.adapter.read();
    if (!snapshot.text.trim()) return;
    this.text.textContent = snapshot.text.slice(0, PROOFING_CONTENT_MAX) + "\n";
    this.phase = "checking";
    this.emit();
    const pending = localEnabled
      ? this.options.check(snapshot.text)
      : Promise.resolve({
          language: resolveWritingLocale(settings.locale)!.language,
          issues: [],
          checkedTo: 0,
          complete: false,
        } satisfies WritingResult);
    this.pending = pending;
    try {
      const result = await pending;
      if (
        epoch !== this.epoch ||
        !this.allowed() ||
        snapshot.text !== this.adapter.read().text
      )
        return;
      this.snapshot = this.adapter.read();
      this.result = {
        ...result,
        complete:
          result.complete &&
          snapshot.complete &&
          snapshot.text.length <= PROOFING_CONTENT_MAX,
      };
      this.phase = localEnabled ? "ready" : "idle";
      if (!localEnabled)
        this.feedback =
          "On-device checks are off. Grammar needs Enhanced checks and permission.";
      this.render();
      this.emit();
      if (this.options.enhanced && !localOnly) {
        const controller = new AbortController();
        this.enhancedRequest = controller;
        // Local results stay usable while the bounded enhanced request runs.
        this.pending = undefined;
        this.feedback = localEnabled
          ? "Local checks ready. Checking enhanced suggestions…"
          : "Checking enhanced suggestions…";
        this.emit();
        try {
          const at =
            this.adapter.selection(snapshot)?.from ?? snapshot.text.length;
          const hosted = await this.options.enhanced(
            snapshot.text,
            at,
            epoch,
            automatic ? "automatic" : "manual",
            controller.signal,
          );
          if (
            controller.signal.aborted ||
            epoch !== this.epoch ||
            !this.allowed() ||
            snapshot.text !== this.adapter.read().text
          )
            return;
          this.result = {
            ...this.result,
            issues: mergeEnhanced(this.result.issues, hosted.issues),
          };
          this.feedback =
            hosted.notice ||
            (localEnabled
              ? ""
              : hosted.checked
                ? "Enhanced paragraph checked. On-device checks are off."
                : "On-device checks are off. Grammar needs Enhanced checks and permission.");
          if (!localEnabled && hosted.issues.length) this.phase = "ready";
          this.render();
          this.emit();
        } catch {
          if (
            !controller.signal.aborted &&
            epoch === this.epoch &&
            this.allowed()
          ) {
            this.feedback = localEnabled
              ? "Enhanced checks unavailable. Basic results are shown."
              : "Enhanced checks unavailable. Basic checks are off.";
            this.emit();
          }
        } finally {
          if (this.enhancedRequest === controller)
            this.enhancedRequest = undefined;
        }
      }
    } catch {
      if (epoch === this.epoch) {
        this.phase = "failed";
        this.emit("Writing check failed. Try again.");
      }
    } finally {
      if (this.pending === pending) this.pending = undefined;
    }
  }
  private render() {
    this.text.textContent =
      (this.snapshot?.text.slice(0, PROOFING_CONTENT_MAX) ?? "") + "\n";
    this.clearHighlights();
    if (
      !this.result ||
      !this.snapshot ||
      !this.allowed() ||
      !this.options.settings().highlights
    )
      return;
    if (!this.adapter.control) {
      if (typeof Highlight === "undefined" || !CSS.highlights) return;
      for (const category of ["spelling", "grammar"]) {
        const ranges = this.issues()
          .filter(
            (issue) =>
              (issue.rule === "spelling" ? "spelling" : "grammar") === category,
          )
          .map((issue) => this.snapshot!.range(issue.from, issue.to))
          .filter((range): range is Range => !!range);
        CSS.highlights.set(
          `${this.highlights}-${category}`,
          new Highlight(...ranges),
        );
      }
      if (!this.highlightSheet) {
        this.highlightSheet = new CSSStyleSheet();
        this.highlightSheet.replaceSync(
          `::highlight(${this.highlights}-spelling){text-decoration:underline wavy light-dark(#b42318,#ffb4ab);text-underline-offset:3px}::highlight(${this.highlights}-grammar){text-decoration:underline dotted light-dark(#9a4d00,#ffd08a);text-underline-offset:3px}`,
        );
        const root = this.editor.getRootNode() as Document | ShadowRoot;
        root.adoptedStyleSheets = [
          ...root.adoptedStyleSheets,
          this.highlightSheet,
        ];
      }
      return;
    }
    this.text.replaceChildren();
    let at = 0;
    for (const issue of this.issues()) {
      if (issue.from < at) continue;
      this.text.append(
        document.createTextNode(this.snapshot.text.slice(at, issue.from)),
      );
      const mark = document.createElement("mark");
      mark.className = issue.rule === "spelling" ? "spelling" : "grammar";
      mark.dataset.issue = issue.id;
      mark.textContent = issue.original;
      this.text.append(mark);
      at = issue.to;
    }
    this.text.append(
      document.createTextNode(
        this.snapshot.text.slice(at, this.result.checkedTo) + "\n",
      ),
    );
    this.position();
  }
  private clearHighlights() {
    if (typeof CSS !== "undefined" && CSS.highlights)
      for (const category of ["spelling", "grammar"])
        CSS.highlights.delete(`${this.highlights}-${category}`);
  }
  private schedulePosition() {
    if (this.frame !== undefined || this.events.signal.aborted) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.position();
    });
  }
  private position() {
    const rect = this.editor.getBoundingClientRect(),
      computed = getComputedStyle(this.editor);
    this.host.style.colorScheme = computed.colorScheme;
    Object.assign(this.mirror.style, {
      left: `${rect.left + this.editor.clientLeft}px`,
      top: `${rect.top + this.editor.clientTop}px`,
      width: `${this.editor.clientWidth}px`,
      height: `${this.editor.clientHeight}px`,
    });
    for (const key of [
      "font",
      "fontFamily",
      "fontSize",
      "fontWeight",
      "fontStyle",
      "fontVariant",
      "lineHeight",
      "letterSpacing",
      "wordSpacing",
      "textIndent",
      "textAlign",
      "tabSize",
      "direction",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
    ] as const)
      this.text.style[key] = computed[key];
    this.text.style.whiteSpace =
      this.editor instanceof HTMLInputElement ? "pre" : "pre-wrap";
    const inputOffset =
      this.editor instanceof HTMLInputElement
        ? Math.max(
            0,
            (this.editor.clientHeight -
              this.text.getBoundingClientRect().height) /
              2,
          )
        : 0;
    this.text.style.transform = `translate(${-this.editor.scrollLeft}px, ${inputOffset - this.editor.scrollTop}px)`;
    if (this.options.indicator && this.state()) {
      this.badge.hidden = false;
      const width = this.badge.getBoundingClientRect().width,
        height = this.badge.getBoundingClientRect().height;
      const content = {
        left: rect.left + this.editor.clientLeft,
        top: rect.top + this.editor.clientTop,
        right: rect.left + this.editor.clientLeft + this.editor.clientWidth,
        bottom: rect.top + this.editor.clientTop + this.editor.clientHeight,
      };
      const resizeInset =
        this.editor instanceof HTMLTextAreaElement && computed.resize !== "none"
          ? 18
          : 6;
      const left = content.right - width - resizeInset;
      const top =
        this.editor instanceof HTMLInputElement
          ? content.top + (this.editor.clientHeight - height) / 2
          : content.bottom - height - 6;
      const key = [
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        this.editor.clientWidth,
        this.editor.clientHeight,
        this.editor.scrollTop,
        this.editor.scrollLeft,
        computed.font,
        computed.padding,
        computed.direction,
      ].join(":");
      // Pausing never reads field text just to draw UI. Reuse only a placement
      // already verified for this geometry; edits/DOM changes clear that proof.
      const previous = this.placement;
      let safe =
        previous?.key === key &&
        left >= previous.left &&
        top >= previous.top &&
        left + width <= previous.left + previous.width &&
        top + height <= previous.top + previous.height;
      if (
        this.allowed() &&
        (this.options.settings().spelling || this.options.settings().grammar)
      ) {
        const control = this.adapter.control;
        const projection = control ? undefined : this.adapter.read();
        const range = document.createRange();
        range.selectNodeContents(this.text);
        const occupied = control
          ? [...range.getClientRects()]
          : (projection?.rects?.() ?? []);
        if (control) {
          const cursor = control.selectionEnd ?? 0;
          const walker = document.createTreeWalker(
            this.text,
            NodeFilter.SHOW_TEXT,
          );
          let offset = cursor,
            node: Node | null;
          while ((node = walker.nextNode())) {
            const length = node.nodeValue?.length ?? 0;
            if (offset <= length) {
              range.setStart(node, offset);
              range.collapse(true);
              occupied.push(...range.getClientRects());
              break;
            }
            offset -= length;
          }
        } else {
          const selection = document.getSelection();
          if (
            selection?.rangeCount &&
            this.editor.contains(selection.anchorNode)
          )
            occupied.push(...selection.getRangeAt(0).getClientRects());
        }
        const known = control
          ? control.value.length <= PROOFING_CONTENT_MAX ||
            (!(control instanceof HTMLInputElement) &&
              this.text.getBoundingClientRect().bottom >= content.bottom)
          : projection?.complete ||
            occupied.some((box) => box.bottom >= content.bottom);
        safe =
          !!known &&
          !occupied.some(
            (box) =>
              box.height > 0 &&
              left < box.right + 3 &&
              left + width > box.left - 3 &&
              top < box.bottom + 3 &&
              top + height > box.top - 3,
          );
      }
      const hit = (x: number, y: number) => {
        let node = document.elementFromPoint(x, y);
        while (node?.shadowRoot) {
          const child = node.shadowRoot.elementFromPoint(x, y);
          if (!child || child === node) break;
          node = child;
        }
        return (
          !!node &&
          (node === this.editor ||
            this.editor.contains(node) ||
            this.shadow.contains(node))
        );
      };
      safe =
        !!safe &&
        Math.abs(rect.width - this.editor.offsetWidth) < 2 &&
        Math.abs(rect.height - this.editor.offsetHeight) < 2 &&
        left >= rect.left + 2 &&
        top >= rect.top + 2 &&
        left + width <= rect.right - 2 &&
        top + height <= rect.bottom - 2 &&
        left >= content.left + 2 &&
        top >= content.top + 2 &&
        left + width <= content.right - 2 &&
        top + height <= content.bottom - 2 &&
        left >= 0 &&
        top >= 0 &&
        left + width <= innerWidth &&
        top + height <= innerHeight &&
        [
          [left + 1, top + 1],
          [left + width - 1, top + 1],
          [left + 1, top + height - 1],
          [left + width - 1, top + height - 1],
        ].every(([x, y]) => hit(x, y));
      this.badge.hidden = !safe;
      this.placement = safe ? { key, left, top, width, height } : undefined;
      this.badge.style.left = `${left}px`;
      this.badge.style.top = `${top}px`;
    }
    if (!this.card.hidden) {
      const marker =
        this.snapshot && this.reviewIssue
          ? (this.snapshot
              .range(this.reviewIssue.from, this.reviewIssue.to)
              ?.getBoundingClientRect() ??
            this.text
              .querySelector<HTMLElement>(
                `mark[data-issue="${CSS.escape(this.reviewIssue.id)}"]`,
              )
              ?.getBoundingClientRect())
          : undefined;
      const anchor =
        marker &&
        marker.height &&
        marker.top >= rect.top &&
        marker.bottom <= rect.bottom
          ? marker
          : rect;
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const width = Math.min(
        viewport?.width ?? innerWidth,
        document.documentElement.clientWidth,
      );
      this.card.style.width = `${Math.min(this.quickReview ? 310 : 340, width - 24)}px`;
      const card = this.card.getBoundingClientRect();
      const list = this.card.querySelector<HTMLElement>(".review-list");
      const placement = placeWritingOverlay(
        anchor,
        {
          left,
          top,
          right: left + width,
          bottom: top + (viewport?.height ?? innerHeight),
        },
        {
          width: card.width,
          height:
            card.height +
            Math.max(0, (list?.scrollHeight ?? 0) - (list?.clientHeight ?? 0)),
        },
      );
      if (!placement || (this.reviewIssue && anchor === rect)) {
        this.close(false);
        return;
      }
      this.card.style.left = `${placement.left}px`;
      this.card.style.top = `${placement.top}px`;
      this.card.style.maxHeight = `${placement.maxHeight}px`;
    }
  }
  private reviewIssue: WritingIssue | undefined;
  private reveal(issue?: WritingIssue) {
    this.reviewIssue = issue;
    if (!issue) this.quickReview = false;
    for (const mark of this.text.querySelectorAll<HTMLElement>(
      "mark[data-issue]",
    ))
      mark.dataset.active = String(mark.dataset.issue === issue?.id);
    if (issue && this.allowed()) {
      const marker =
        this.snapshot?.range(issue.from, issue.to)?.getBoundingClientRect() ??
        this.text
          .querySelector<HTMLElement>(
            `mark[data-issue="${CSS.escape(issue.id)}"]`,
          )
          ?.getBoundingClientRect();
      if (marker) {
        const field = this.editor.getBoundingClientRect();
        if (marker.top < field.top + 8)
          this.editor.scrollTop += marker.top - field.top - 8;
        else if (marker.bottom > field.bottom - 8)
          this.editor.scrollTop += marker.bottom - field.bottom + 8;
      }
    }
    this.schedulePosition();
  }
  reviewOpen(issue?: WritingIssue) {
    this.tools?.close(false);
    if (!this.eligible() || this.composing) return;
    this.quickReview = !!issue;
    this.reviewSelection = this.snapshot
      ? this.adapter.selection(this.snapshot)
      : null;
    this.returnTo =
      this.shadow.activeElement === this.badge
        ? this.badge
        : document.activeElement instanceof HTMLButtonElement
          ? document.activeElement
          : this.editor;
    if (
      !this.paused &&
      (!this.result || this.snapshot?.text !== this.adapter.read().text) &&
      this.phase !== "checking"
    ) {
      if (this.phase === "ready") this.invalidate();
      void this.check(false, { localOnly: true });
    }
    this.reveal(issue);
    this.reviewView.select(issue?.id);
    this.card.hidden = false;
    this.badge.setAttribute("aria-expanded", "true");
    this.position();
    (
      this.card.querySelector<HTMLElement>(
        ".replacement, .issue-actions button",
      ) ??
      this.card.querySelector<HTMLElement>(".issue-label") ??
      this.card.querySelector<HTMLElement>(".review-list")
    )?.focus({ preventScroll: true });
  }
  // Kept for the panel's existing Check writing entry point.
  review(issue?: WritingIssue) {
    this.reviewOpen(issue);
  }
  async action(raw: ReviewAction, remote = false) {
    const action = reviewActionSchema.parse(raw);
    if (
      action.editorId !== this.editorId ||
      action.revision !== this.epoch ||
      !this.eligible() ||
      (remote && document.hidden)
    )
      return;
    if (action.action === "pause" || action.action === "resume") {
      const wasOpen = !this.card.hidden;
      this.paused = action.action === "pause";
      this.tools?.refresh();
      this.ignored.clear();
      this.previousText = "";
      this.invalidate();
      if (!this.paused) void this.check(false, { localOnly: true });
      this.card.hidden = !wasOpen;
      this.badge.setAttribute("aria-expanded", String(wasOpen));
      this.emit();
      return;
    }
    if (!this.allowed()) return;
    if (action.action === "check") {
      const wasOpen = !this.card.hidden;
      void this.check();
      this.card.hidden = !wasOpen;
      this.badge.setAttribute("aria-expanded", String(wasOpen));
      return;
    }
    const issue = this.issues().find((issue) => issue.id === action.issueId);
    if (
      !issue ||
      !this.snapshot ||
      this.snapshot.text !== this.adapter.read().text
    ) {
      this.changed();
      return;
    }
    if (action.action === "ignore") {
      this.ignored.set(`${issue.rule}:${issue.from}:${issue.original}`, issue);
      this.reviewIssue = undefined;
      this.render();
      this.emit();
      if (this.quickReview) {
        this.close(false);
        this.restoreReviewSelection();
      }
      return;
    }
    if (action.action === "word" && issue.rule === "spelling") {
      if (this.pendingWord) return;
      const epoch = this.epoch;
      this.pendingWord = issue.original;
      this.emit();
      try {
        await this.options.addWord(issue.original);
        if (epoch === this.epoch) this.refresh();
      } catch {
        if (epoch === this.epoch) {
          this.feedback = "Word could not be saved. Try again.";
          this.emit();
        }
      } finally {
        this.pendingWord = undefined;
        this.emit();
      }
      return;
    }
    if (
      action.action !== "apply" ||
      action.replacement === undefined ||
      !issue.replacements.includes(action.replacement)
    )
      return;
    const snapshot = this.snapshot;
    if (!this.adapter.control && !snapshot.complete) {
      if (action.replacement === "") {
        this.feedback = "Remove the marked text manually.";
        this.emit();
        return;
      }
      const epoch = this.epoch,
        ok = await copyText(action.replacement);
      if (epoch === this.epoch) {
        this.feedback = ok
          ? "Correction copied. Edit this field manually."
          : "Copy failed. Edit this field manually.";
        this.emit();
      }
      return;
    }
    if (
      !this.adapter.replace(snapshot, issue.from, issue.to, action.replacement)
    ) {
      this.feedback =
        "This editor could not apply the correction. Check the text before editing manually.";
      this.phase = "failed";
      this.emit();
      return;
    }
    this.close(false);
    this.changed();
    const epoch = this.epoch;
    copyWritingChoice(action.replacement, (message) => {
      if (epoch !== this.epoch || !this.eligible()) return;
      if (this.options.feedback) this.options.feedback(message);
      else {
        this.feedback = message;
        this.emit();
      }
    });
  }
  close(focus = true) {
    const open = !this.card.hidden;
    this.card.hidden = true;
    this.reveal();
    this.badge.setAttribute("aria-expanded", "false");
    if (focus && open && this.editor.isConnected)
      (this.returnTo.isConnected && this.returnTo.getClientRects().length
        ? this.returnTo
        : this.editor
      ).focus({ preventScroll: true });
  }
  private restoreReviewSelection() {
    if (!this.reviewSelection || !this.snapshot || !this.allowed()) return;
    if (this.snapshot.text !== this.adapter.read().text) return;
    this.editor.focus({ preventScroll: true });
    const { from, to } = this.reviewSelection;
    if (this.adapter.control) this.adapter.control.setSelectionRange(from, to);
    else {
      const range = this.snapshot.range(from, to);
      if (range) {
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
  }
  destroy() {
    this.tools?.destroy();
    this.invalidate();
    this.events.abort();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.resize.disconnect();
    this.clearHighlights();
    if (this.highlightSheet) {
      const root = this.editor.getRootNode() as Document | ShadowRoot;
      if ("adoptedStyleSheets" in root)
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
          (sheet) => sheet !== this.highlightSheet,
        );
    }
    this.host.remove();
  }
}

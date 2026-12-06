"use client";
import {
  createContext,
  useContext,
  useMemo,
  type ComponentProps,
  type DragEvent,
  type ReactNode,
} from "react";
import { noteHeadings, type NoteHeading } from "@/lib/note-headings";
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
} from "react-markdown";
import remarkGfm from "remark-gfm";
import { Square, SquareCheck, Link as LinkIcon } from "lucide-react";
import { mediaReferenceId } from "@lib/shared/media";
import { RecordingPlayer } from "./recording-player";
import { mediaSource } from "@/lib/media-path";
import { followsGroveTitle } from "@lib/shared/internal-links";
import { InternalLink } from "./internal-link";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  parseSectionHref,
  type LinkedSection,
} from "@lib/shared/linked-sections";
import {
  parseNoteMarkdown,
  type MarkdownNode as SourceNode,
} from "@lib/shared/markdown";
import { NOTE_CONTENT_MAX } from "@lib/shared/limits";
import { useWorkspaceCache } from "./workspace-cache";

type SharedLinks = { root: string; origin: string; linkedNoteIds: string[] };
type MarkdownOptions = {
  onUseTranscript?: (text: string) => void;
  onImageDrag?: (
    event: DragEvent<HTMLImageElement>,
    from: number,
    to: number,
  ) => void;
  onImageMove?: (from: number, to: number, direction: "up" | "down") => void;
  media?: { noteId: string; version?: number; live?: boolean };
  source: string;
  shared?: SharedLinks;
  passageText?: (value: string, start: number, linked: boolean) => ReactNode;
  onToggleTask?: (offset: number, checked: boolean) => void;
  disabled?: boolean;
  headings?: NoteHeading[];
  onCopySection?: (heading: NoteHeading) => void;
  targets?: Map<number, NoteHeading>;
  liveSections?: boolean;
  quoted?: boolean;
  sections?: Map<number, { noteId: string; headingId: string }>;
};
const MarkdownContext = createContext<MarkdownOptions>({ source: "" });
const TaskContext = createContext<{ offset: number; label: string } | null>(
  null,
);
type MarkdownNode = NonNullable<ExtraProps["node"]>;

function textContent(
  node: MarkdownNode | MarkdownNode["children"][number],
): string {
  if (node.type === "text") return node.value;
  return "children" in node ? node.children.map(textContent).join("") : "";
}

function TaskItem({
  node,
  children,
  ...props
}: ComponentProps<"li"> & ExtraProps) {
  const { source, targets } = useContext(MarkdownContext);
  const start = node?.position?.start.offset;
  // The parsed list item supplies the source boundary: fenced examples and
  // repeated/nested labels cannot accidentally target another checkbox.
  const marker =
    typeof start === "number" &&
    node?.properties.className?.toString().includes("task-list-item")
      ? /^(?:[-+*]|\d+[.)])\s+\[([ xX])\](?=\s|$)/.exec(source.slice(start))
      : null;
  const task =
    marker && typeof start === "number"
      ? {
          offset: start + marker[0].indexOf("[") + 1,
          label:
            node!.children
              .filter(
                (child) =>
                  child.type !== "element" ||
                  !["ul", "ol"].includes(child.tagName),
              )
              .map(textContent)
              .join("")
              .trim() || "Task",
        }
      : null;
  return (
    <li
      {...props}
      id={targets?.get(start ?? -1)?.id}
      data-section-id={targets?.get(start ?? -1)?.id}
    >
      <TaskContext.Provider value={task}>{children}</TaskContext.Provider>
    </li>
  );
}

function TaskCheckbox({ checked }: ComponentProps<"input">) {
  const { onToggleTask, disabled, shared } = useContext(MarkdownContext);
  const task = useContext(TaskContext);
  const icon = checked ? (
    <SquareCheck size={17} aria-hidden="true" />
  ) : (
    <Square size={17} aria-hidden="true" />
  );
  return task && onToggleTask && !shared ? (
    <button
      type="button"
      role="checkbox"
      aria-checked={!!checked}
      aria-label={task.label}
      disabled={disabled}
      data-focus-key={`note-task-${task.offset}`}
      className="markdown-task markdown-task-toggle"
      onClick={() => onToggleTask(task.offset, !checked)}
    >
      {icon}
    </button>
  ) : (
    <span
      className="markdown-task"
      role="img"
      aria-label={checked ? "Completed" : "Not completed"}
    >
      {icon}
    </span>
  );
}

function sharedLink(href: string | undefined, shared: SharedLinks | undefined) {
  if (!href || !shared) return href;
  try {
    const url = new URL(href, shared.origin);
    if (url.origin === shared.origin && /^\/app(?:\/|$)/.test(url.pathname)) {
      const id = url.pathname
        .match(/^\/app\/memories\/([0-9a-f-]+)(?:\/edit)?$/i)?.[1]
        ?.toLowerCase();
      return id && shared.linkedNoteIds.includes(id)
        ? `${shared.root}/notes/${id}${url.hash}`
        : undefined;
    }
    return href;
  } catch {
    return undefined;
  }
}

function Heading({ node, children }: ComponentProps<"h1"> & ExtraProps) {
  const { shared, targets, onCopySection } = useContext(MarkdownContext);
  const level = Number(node?.tagName.slice(1) ?? 1);
  const Tag =
    `h${shared ? Math.max(2, level) : level <= 3 ? level + 2 : level}` as
      | "h2"
      | "h3"
      | "h4"
      | "h5"
      | "h6";
  const heading = targets?.get(node?.position?.start.offset ?? -1);
  return (
    <Tag
      id={heading?.id}
      data-section-id={heading?.id}
      aria-label={shared && onCopySection ? heading?.title : undefined}
    >
      {children}
      {shared && heading && onCopySection && (
        <button
          className="shared-section-copy"
          aria-label={`Copy link to ${heading.title}`}
          onClick={() => onCopySection(heading)}
        >
          <LinkIcon size={14} aria-hidden="true" />
        </button>
      )}
    </Tag>
  );
}

function SectionQuote({
  noteId,
  headingId,
  from,
  to,
}: {
  noteId: string;
  headingId: string;
  from?: number;
  to?: number;
}) {
  const cache = useWorkspaceCache();
  const section = useQuery(cache.sectionRead<LinkedSection>(noteId, headingId));
  if (section.isPending || (section.isFetching && !section.data))
    return <p role="status">Opening linked section…</p>;
  if (section.isError || !section.data)
    return <p role="status">Section unavailable.</p>;
  const { heading, content } = section.data;
  return (
    <blockquote
      className="linked-section"
      data-source-from={from}
      data-source-to={to}
    >
      {content === null ? (
        <p>{heading.title} · Too long to preview</p>
      ) : (
        <Markdown headings={[]} quoted>
          {content}
        </Markdown>
      )}
      <Link prefetch={false} href={`/app/memories/${noteId}#${heading.anchor}`}>
        Open source section
      </Link>
    </blockquote>
  );
}

// Stable renderer identities preserve the focused task control during autosave.
function annotatePassages() {
  function visit(node: SourceNode, linked: boolean): void {
    if (node.type === "text" && node.position) {
      node.data = {
        ...node.data,
        hName: "span",
        hProperties: {
          "data-text-start": node.position.start.offset,
          "data-text-end": node.position.end.offset,
          "data-linked": linked,
        },
      };
    } else if ("children" in node) {
      for (const child of node.children)
        visit(
          child,
          linked || node.type === "link" || node.type === "linkReference",
        );
    }
  }
  return (tree: SourceNode) => visit(tree, false);
}
const components: Components = {
  span: function Passage({ node, children }) {
    const { source, passageText } = useContext(MarkdownContext);
    const start = node?.properties["data-text-start"],
      end = node?.properties["data-text-end"];
    if (
      passageText &&
      typeof start === "number" &&
      typeof end === "number" &&
      typeof children === "string" &&
      source.slice(start, end) === children
    )
      return passageText(
        children,
        start,
        node?.properties["data-linked"] === true,
      );
    return <span>{children}</span>;
  },
  p: function Paragraph({ node, children }) {
    const { sections, quoted } = useContext(MarkdownContext);
    const section = sections?.get(node?.position?.start.offset ?? -1);
    return section ? (
      <SectionQuote
        {...section}
        from={node?.position?.start.offset}
        to={node?.position?.end.offset}
      />
    ) : (
      <p
        data-source-from={quoted ? undefined : node?.position?.start.offset}
        data-source-to={quoted ? undefined : node?.position?.end.offset}
      >
        {children}
      </p>
    );
  },
  li: TaskItem,
  input: TaskCheckbox,
  a: function Link({ href, children, node, title }) {
    const { shared, media, onUseTranscript, source } =
      useContext(MarkdownContext);
    const recording = mediaReferenceId(href ?? "");
    if (recording) {
      if (!media) return <span>{children}</span>;
      const url = mediaSource(
        media.noteId,
        recording,
        media.live ? undefined : media.version,
        shared?.root,
      );
      return (
        <span
          data-note-media={!shared ? "recording" : undefined}
          data-note-from={node?.position?.start.offset}
          data-note-to={node?.position?.end.offset}
          data-note-url={href}
          tabIndex={!shared ? 0 : undefined}
          role="group"
          aria-label="Recording"
        >
          <RecordingPlayer
            key={`${media.noteId}:${recording}`}
            src={url}
            title={children}
            noteId={media.noteId}
            mediaId={recording}
            shared={!!shared}
            mediaVersion={media.version}
            onUse={onUseTranscript}
            speechVersion={media.live ? media.version : undefined}
          />
        </span>
      );
    }
    const target = sharedLink(href, shared);
    if (target && !shared) {
      const start = node?.position?.start.offset,
        end = node?.position?.end.offset;
      const syntax =
        typeof start === "number" && typeof end === "number"
          ? source.slice(start, end)
          : "";
      const autolink = syntax === target || syntax === `<${target}>`;
      return (
        <InternalLink
          href={target}
          followTitle={followsGroveTitle(
            node ? textContent(node) : "",
            target,
            title,
            autolink,
          )}
        >
          {children}
        </InternalLink>
      );
    }
    return target ? (
      <a
        href={target}
        rel={shared ? "noreferrer noopener nofollow" : undefined}
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    );
  },
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  // Notes do not make third-party image requests just by being opened.
  img: function ImageLink({ src, alt, node }) {
    const { shared, media, onImageDrag, onImageMove } =
      useContext(MarkdownContext);
    const id = typeof src === "string" ? mediaReferenceId(src) : null;
    if (id) {
      if (!media) return <span>Image: {alt || "Attachment"}</span>;
      const url = mediaSource(media.noteId, id, media.version, shared?.root);
      // Authenticated same-origin bytes must bypass the public Next image cache.
      const from = node?.position?.start.offset,
        to = node?.position?.end.offset;
      const movable =
        !shared &&
        onImageDrag &&
        typeof from === "number" &&
        typeof to === "number";
      return (
        <span
          className="owned-image"
          data-note-media={!shared ? "image" : undefined}
          data-note-from={from}
          data-note-to={to}
          data-note-url={typeof src === "string" ? src : undefined}
          tabIndex={!shared ? 0 : undefined}
          role="group"
          aria-label={alt || "Attached image"}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={url}
            src={url}
            alt={alt || "Attached image"}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={!!movable}
            onDragStart={
              movable ? (event) => onImageDrag(event, from, to) : undefined
            }
            style={{
              maxWidth: "100%",
              maxHeight: "70vh",
              height: "auto",
              objectFit: "contain",
            }}
          />
          {movable && onImageMove && (
            <span className="owned-image-actions">
              <button
                type="button"
                onClick={() => onImageMove(from, to, "up")}
                aria-label={`Move ${alt || "image"} up`}
              >
                Move up
              </button>
              <button
                type="button"
                onClick={() => onImageMove(from, to, "down")}
                aria-label={`Move ${alt || "image"} down`}
              >
                Move down
              </button>
            </span>
          )}
        </span>
      );
    }
    const target =
      typeof src === "string" ? sharedLink(src, shared) : undefined;
    return target ? (
      <a
        href={target}
        rel={shared ? "noreferrer noopener nofollow" : undefined}
      >
        Image: {alt || "Open image"}
      </a>
    ) : null;
  },
  table: ({ children }) => (
    <div className="markdown-table">
      <table>{children}</table>
    </div>
  ),
};

export function Markdown({
  children,
  ...options
}: Omit<MarkdownOptions, "source"> & { children: string }) {
  const headings = useMemo(
    () => options.headings ?? noteHeadings(children),
    [children, options.headings],
  );
  const targets = useMemo(
    () => new Map(headings.map((heading) => [heading.from, heading])),
    [headings],
  );
  const sections = useMemo(() => {
    if (
      !options.liveSections ||
      options.shared ||
      !children.includes("#grove-section-v1-") ||
      children.length > NOTE_CONTENT_MAX
    )
      return;
    const refs = new Map<number, { noteId: string; headingId: string }>();
    for (const block of parseNoteMarkdown(children).children) {
      if (
        block.type !== "paragraph" ||
        block.children.length !== 1 ||
        !block.position
      )
        continue;
      const link = block.children[0];
      const ref = link.type === "link" && parseSectionHref(link.url);
      if (ref) refs.set(block.position.start.offset!, ref);
      if (refs.size === 12) break;
    }
    return refs;
  }, [children, options.liveSections, options.shared]);
  return (
    <MarkdownContext.Provider
      value={{ source: children, ...options, headings, targets, sections }}
    >
      <div className="memory-markdown">
        <ReactMarkdown
          remarkPlugins={
            options.passageText ? [remarkGfm, annotatePassages] : [remarkGfm]
          }
          skipHtml
          urlTransform={(url) =>
            mediaReferenceId(url) ? url : defaultUrlTransform(url)
          }
          components={components}
        >
          {children}
        </ReactMarkdown>
      </div>
    </MarkdownContext.Provider>
  );
}

"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye, RefreshCw } from "lucide-react";
import type { FilePreview, UploadedFile } from "@lib/shared/files";
import { useWorkspaceCache } from "./workspace-cache";
import { InspectorDialog } from "./ui/inspector-dialog";
import { AudioPlayer } from "./audio-player";
import { PdfViewer } from "./pdf-viewer";
import { ViewerZoomControl, type ViewerZoom } from "./file-viewer-controls";
import { Button, IconButton } from "./ui/button";

export function FilePreviewButton({ file }: { file: UploadedFile }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        className="file-preview-button"
        aria-label={`Preview ${file.filename}`}
        onClick={() => setOpen(true)}
      >
        <Eye size={16} aria-hidden="true" /> Preview
      </Button>
      {open ? <Preview file={file} close={() => setOpen(false)} /> : null}
    </>
  );
}

function Preview({ file, close }: { file: UploadedFile; close: () => void }) {
  const cache = useWorkspaceCache();
  const [attempt, setAttempt] = useState(0);
  const [nonce] = useState(() => crypto.randomUUID());
  const query = useQuery({
    ...cache.resource<FilePreview>("/files/preview", {
      source: file.source,
      id: file.id,
    }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
  });
  // Never retain private preview content on a failed authorization/refresh.
  const preview =
    query.error || query.errorUpdatedAt > query.dataUpdatedAt
      ? undefined
      : query.data;
  const refreshing = query.isFetching || query.isPaused;
  const status = query.isPaused
    ? "Offline"
    : query.error
      ? "Preview failed"
      : query.isFetching
        ? "Loading…"
        : !preview
          ? "Unavailable"
          : preview.status === "pending"
            ? "Not ready"
            : preview.status === "unavailable"
              ? "No preview"
              : preview.status === "ready" &&
                  preview.kind === "document" &&
                  preview.truncated
                ? "Excerpt"
                : "";
  return (
    <InspectorDialog
      title={file.filename}
      close={close}
      header={
        <div className="file-preview-heading">
          <div className="file-preview-title">
            <h2 title={file.filename}>{file.filename}</h2>
            <div className="file-preview-status" role="status">
              {status}
            </div>
          </div>
          <div className="file-preview-actions">
            <IconButton
              className="file-preview-refresh"
              label="Refresh preview"
              aria-disabled={refreshing}
              aria-busy={query.isFetching}
              onClick={() => {
                if (refreshing) return;
                setAttempt((value) => value + 1);
                void query.refetch({ cancelRefetch: false });
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
            </IconButton>
            {preview?.status === "ready" && "path" in preview ? (
              <a
                className="app-icon"
                href={`/api/grove${preview.path}`}
                download
                aria-label="Download original"
                title="Download original"
              >
                <Download size={16} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="file-preview" data-kind={preview?.kind ?? file.kind}>
        {preview?.status === "ready" ? (
          preview.kind === "document" ? (
            <pre
              className="file-preview-text"
              tabIndex={0}
              role="region"
              aria-label="Text preview"
            >
              {preview.text}
            </pre>
          ) : (
            <MediaPreview
              key={`${preview.path}:${attempt}`}
              preview={preview}
              filename={file.filename}
              cacheKey={`${nonce}-${attempt}`}
            />
          )
        ) : null}
      </div>
    </InspectorDialog>
  );
}

function MediaPreview({
  preview,
  filename,
  cacheKey,
}: {
  preview: Extract<FilePreview, { path: string }>;
  filename: string;
  cacheKey: string;
}) {
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<ViewerZoom>("fit");
  const [size, setSize] = useState<{ width: number; height: number }>();
  // WebKit may reuse decoded media even after a no-store response. Each open or
  // explicit refresh must request the authorized reader again. The BFF ignores
  // this presentation-only nonce while preserving the exact revision parameter.
  const path = `/api/grove${preview.path}${preview.path.includes("?") ? "&" : "?"}_preview=${cacheKey}`;
  return preview.kind === "pdf" ? (
    <PdfViewer src={path} />
  ) : preview.kind === "image" ? (
    <div className="image-viewer">
      <div
        className="file-viewer-toolbar"
        role="group"
        aria-label="Image controls"
      >
        <ViewerZoomControl value={zoom} change={setZoom} />
      </div>
      <div
        className="file-viewer-stage"
        tabIndex={0}
        role="region"
        aria-label="Image preview"
      >
        {failed ? (
          <p className="file-viewer-message" role="status">
            Couldn’t load this preview.
          </p>
        ) : (
          <>
            {/* The authenticated original must not pass through Next Image's shared cache. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="file-preview-image"
              style={
                zoom === "fit"
                  ? undefined
                  : {
                      width: size ? `${size.width * zoom}px` : `${zoom * 100}%`,
                      maxWidth: "none",
                      maxHeight: "none",
                    }
              }
              src={path}
              alt={filename}
              width={size?.width}
              height={size?.height}
              decoding="async"
              onLoad={(event) =>
                setSize({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                })
              }
              onError={() => setFailed(true)}
            />
          </>
        )}
      </div>
    </div>
  ) : (
    <AudioPlayer src={path} label={filename} />
  );
}

"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import type { FilePreview, UploadedFile } from "@lib/shared/files";
import { useWorkspaceCache } from "./workspace-cache";
import { InspectorDialog } from "./ui/inspector-dialog";

export function FilePreviewButton({ file }: { file: UploadedFile }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="file-preview-button text-button"
        aria-label={`Preview ${file.filename}`}
        onClick={() => setOpen(true)}
      >
        <Eye size={16} aria-hidden="true" />
        Preview
      </button>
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
  return (
    <InspectorDialog title={file.filename} close={close}>
      <div className="file-preview" data-kind={file.kind}>
        <button
          type="button"
          className="file-preview-refresh text-button"
          aria-disabled={query.isFetching}
          onClick={() => {
            if (query.isFetching) return;
            setAttempt((value) => value + 1);
            void query.refetch({ cancelRefetch: false });
          }}
        >
          Refresh preview
        </button>
        <div className="file-preview-status" role="status">
          {query.error ? (
            <p>Couldn’t load this preview. Try refreshing it.</p>
          ) : query.isFetching ? (
            <p>Loading preview…</p>
          ) : !preview ? (
            <p>This file is unavailable.</p>
          ) : preview.status === "pending" ? (
            <p>This preview isn’t ready yet.</p>
          ) : preview.status === "unavailable" ? (
            <p>No preview is available for this file.</p>
          ) : preview.status === "ready" && preview.kind === "document" ? (
            <p>
              {preview.truncated ? "Text preview · excerpt" : "Text preview"}
            </p>
          ) : null}
        </div>
        {preview?.status === "ready" ? (
          preview.kind === "document" ? (
            <pre className="file-preview-text">{preview.text}</pre>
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
  // WebKit may reuse decoded media even after a no-store response. Each open or
  // explicit refresh must request the authorized reader again. The BFF ignores
  // this presentation-only nonce while preserving the exact revision parameter.
  const path = `/api/grove${preview.path}${preview.path.includes("?") ? "&" : "?"}_preview=${cacheKey}`;
  return failed ? (
    <div className="file-preview-status" role="status">
      <p>Couldn’t load this preview. Try refreshing it.</p>
    </div>
  ) : preview.kind === "image" ? (
    // Original raster media is already validated, private and revision-scoped.
    // Next Image must not proxy/cache this authenticated session response.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="file-preview-image"
      src={path}
      alt={filename}
      decoding="async"
      onError={() => setFailed(true)}
    />
  ) : (
    <audio
      className="file-preview-audio"
      src={path}
      controls
      preload="none"
      aria-label={`Recording preview: ${filename}`}
      onError={() => setFailed(true)}
    />
  );
}

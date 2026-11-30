"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type {
  PDFDocumentProxy,
  PDFDocumentLoadingTask,
  PDFWorker,
} from "pdfjs-dist";
import { DOC_BYTES_MAX } from "@lib/shared/limits";
import { imageLimits } from "@lib/shared/media";
import { IconButton } from "./ui/button";
import { ViewerZoomControl, type ViewerZoom } from "./file-viewer-controls";

/** One page at a time. Original bytes stay in this dialog's lifetime, never cache. */
export function PdfViewer({ src }: { src: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<ViewerZoom>("fit");
  const [width, setWidth] = useState(640);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let loading: PDFDocumentLoadingTask | undefined;
    let worker: Worker | undefined;
    let pdfWorker: PDFWorker | undefined;
    const dispose = () => {
      controller.abort();
      void loading?.destroy().catch(() => {});
      loading = undefined;
      pdfWorker?.destroy();
      pdfWorker = undefined;
      worker?.terminate();
      worker = undefined;
    };
    const workerFailed = (event: Event) => {
      event.preventDefault();
      if (!active || controller.signal.aborted) return;
      window.clearTimeout(deadline);
      dispose();
      setDocument(null);
      setError(
        "Couldn’t open this PDF. Try refreshing it or download the original.",
      );
    };
    const deadline = window.setTimeout(() => {
      dispose();
      if (active) {
        setDocument(null);
        setError("This PDF took too long to open. Try refreshing it.");
      }
    }, 30000);
    void (async () => {
      try {
        // Load the renderer only after an explicit Preview, never in the app shell.
        const [pdf, response] = await Promise.all([
          import("pdfjs-dist"),
          fetch(src, {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          }),
        ]);
        if (!response.ok) throw new Error("unavailable");
        if (Number(response.headers.get("content-length")) > DOC_BYTES_MAX)
          throw new Error("too_large");
        const bytes = await response.arrayBuffer();
        if (!active || controller.signal.aborted) return;
        if (bytes.byteLength > DOC_BYTES_MAX) throw new Error("too_large");
        // Own the real worker: PDF.js otherwise silently parses on the UI thread
        // when worker construction or loading fails.
        worker = new Worker("/file-viewer/pdf.worker.min.mjs", {
          type: "module",
        });
        worker.addEventListener("error", workerFailed);
        worker.addEventListener("messageerror", workerFailed);
        pdfWorker = pdf.PDFWorker.create({ port: worker });
        loading = pdf.getDocument({
          worker: pdfWorker,
          data: new Uint8Array(bytes),
          enableXfa: false,
          maxImageSize: imageLimits.pixels,
          canvasMaxAreaInBytes: 32_000_000,
          useSystemFonts: false,
          cMapUrl: "/file-viewer/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/file-viewer/standard_fonts/",
          wasmUrl: "/file-viewer/wasm/",
        });
        const loaded = await loading.promise;
        if (active && !controller.signal.aborted) setDocument(loaded);
      } catch (failure) {
        if (active && !controller.signal.aborted) {
          dispose();
          setDocument(null);
          setError(
            failure instanceof Error && failure.name === "PasswordException"
              ? "This PDF needs a password. Download the original to open it."
              : "Couldn’t open this PDF. Try refreshing it or download the original.",
          );
        }
      } finally {
        window.clearTimeout(deadline);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(deadline);
      dispose();
    };
  }, [src]);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(1, entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="pdf-viewer">
      <div
        className="file-viewer-toolbar"
        role="group"
        aria-label="PDF controls"
      >
        <div className="pdf-viewer-pages">
          <IconButton
            label="Previous page"
            disabled={!document || page === 1}
            onClick={() => setPage((value) => value - 1)}
          >
            <ChevronLeft size={18} />
          </IconButton>
          <span className="pdf-viewer-page-number" aria-live="polite">
            {document ? `${page} / ${document.numPages}` : "– / –"}
          </span>
          <IconButton
            label="Next page"
            disabled={!document || page === document.numPages}
            onClick={() => setPage((value) => value + 1)}
          >
            <ChevronRight size={18} />
          </IconButton>
        </div>
        <ViewerZoomControl value={zoom} change={setZoom} />
      </div>
      <div
        className="file-viewer-stage"
        ref={stage}
        tabIndex={0}
        role="region"
        aria-label="PDF page"
      >
        {error ? (
          <p className="file-viewer-message" role="status">
            {error}
          </p>
        ) : document ? (
          <>
            <p className="pdf-viewer-notice">
              Very large images may be omitted. Download the original for full
              detail.
            </p>
            <PdfPage
              key={`${page}:${zoom}:${width}`}
              document={document}
              page={page}
              zoom={zoom}
              width={width}
            />
          </>
        ) : (
          <p className="file-viewer-message" role="status">
            Opening PDF…
          </p>
        )}
      </div>
    </div>
  );
}

function PdfPage({
  document,
  page,
  zoom,
  width,
}: {
  document: PDFDocumentProxy;
  page: number;
  zoom: ViewerZoom;
  width: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [text, setText] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [status, setStatus] = useState("Loading page…");
  useEffect(() => {
    let active = true;
    let render:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    const deadline = window.setTimeout(() => {
      active = false;
      render?.cancel();
      setStatus(
        "This page took too long to display. Try another page or download the original.",
      );
    }, 15000);
    void (async () => {
      try {
        const source = await document.getPage(page);
        if (!active) return;
        const natural = source.getViewport({ scale: 1 });
        const scale = zoom === "fit" ? width / natural.width : zoom;
        const viewport = source.getViewport({ scale });
        // Raster dimensions, not PDF page count, bound canvas allocation.
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          2,
          imageLimits.dimension / viewport.width,
          imageLimits.dimension / viewport.height,
          Math.sqrt(8_000_000 / (viewport.width * viewport.height)),
        );
        const element = canvas.current!;
        element.width = Math.max(1, Math.floor(viewport.width * ratio));
        element.height = Math.max(1, Math.floor(viewport.height * ratio));
        element.style.width = `${viewport.width}px`;
        element.style.height = `${viewport.height}px`;
        render = source.render({
          canvas: element,
          viewport,
          transform: [ratio, 0, 0, ratio, 0, 0],
        });
        const [, content] = await Promise.all([
          render.promise,
          source.getTextContent().catch(() => ({ items: [] })),
        ]);
        if (!active) return;
        const pageText = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        setText(pageText.slice(0, 20000));
        setTruncated(pageText.length > 20000);
        setStatus("");
      } catch {
        if (active)
          setStatus(
            "Couldn’t display this page. Try another page or download the original.",
          );
      } finally {
        window.clearTimeout(deadline);
      }
    })();
    const element = canvas.current;
    return () => {
      active = false;
      window.clearTimeout(deadline);
      render?.cancel();
      if (element) {
        element.width = 0;
        element.height = 0;
      }
    };
  }, [document, page, zoom, width]);
  return (
    <div className="pdf-viewer-page">
      {status ? (
        <p className="file-viewer-message" role="status">
          {status}
        </p>
      ) : null}
      <canvas
        ref={canvas}
        role="img"
        aria-label={`PDF page ${page} of ${document.numPages}`}
        hidden={!!status}
      />
      {text && !status ? (
        <details className="pdf-viewer-text">
          <summary>{truncated ? "Page text excerpt" : "Page text"}</summary>
          <p>{text}</p>
        </details>
      ) : null}
    </div>
  );
}

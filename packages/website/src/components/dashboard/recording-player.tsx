"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/dashboard-api";
import { mediaPath } from "@/lib/media-path";
import { AudioPlayer } from "./audio-player";
import { TranscribeRecording } from "./speech-controls";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceCache } from "./workspace-cache";

function PrivateRecordingAudio({
  noteId,
  mediaId,
  version,
  src,
}: {
  noteId: string;
  mediaId: string;
  version?: number;
  src: string;
}) {
  const cache = useWorkspaceCache();
  const path = `/memories/${noteId}/recording-lengths${version ? `?version=${version}` : ""}`;
  const lengths = useQuery(cache.resource<Record<string, number>>(path));
  return <AudioPlayer src={src} durationMs={lengths.data?.[mediaId]} />;
}
export function RecordingPlayer({
  src,
  title,
  noteId,
  mediaId,
  shared,
  onUse,
  speechVersion,
  mediaVersion,
}: {
  src: string;
  title: ReactNode;
  noteId: string;
  mediaId: string;
  shared: boolean;
  onUse?: (text: string) => void;
  speechVersion?: number;
  mediaVersion?: number;
}) {
  const [open, setOpen] = useState(false),
    [text, setText] = useState(""),
    [version, setVersion] = useState<number>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const operation = useRef<{
    text: string;
    id: string;
    version: number;
  } | null>(null);
  const work = useRef<AbortController | null>(null);
  const [replaced, setReplaced] = useState<{
    text: string;
    revision?: number;
  } | null>(null);
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => work.current?.abort(), []);
  const path = `${mediaPath(noteId, mediaId)}/transcript`;
  useEffect(() => {
    if (!open || shared || version !== undefined) return;
    const controller = new AbortController();
    void api<{ text: string; version: number }>(
      path,
      undefined,
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          setText(result.text);
          setVersion(result.version);
          setError("");
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => controller.abort();
  }, [open, path, shared, version]);
  const save = async () => {
    if (version === undefined || busy) return;
    setBusy(true);
    setError("");
    operation.current ??= { text, id: crypto.randomUUID(), version };
    const controller = new AbortController();
    work.current = controller;
    try {
      const pending = operation.current;
      const result = await api<{ text: string; version: number }>(
        path,
        {
          text: pending.text,
          expectedVersion: pending.version,
          operationId: pending.id,
        },
        "PATCH",
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setVersion(result.version);
        operation.current = null;
        setReplaced(null);
        setSaveUnconfirmed(false);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setSaveUnconfirmed(true);
        setError(errorMessage(error));
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      work.current = null;
    }
  };
  return (
    <span
      className="recording-player"
      style={{ display: "block", width: "100%" }}
    >
      <span className="recording-title">{title}</span>
      {shared ? (
        <AudioPlayer src={src} />
      ) : (
        <PrivateRecordingAudio
          src={src}
          noteId={noteId}
          mediaId={mediaId}
          version={mediaVersion}
        />
      )}
      {!shared && (
        <>
          <button
            type="button"
            className="text-button"
            aria-expanded={open}
            data-transcript-toggle
            onClick={() => setOpen((value) => !value)}
          >
            Transcript
          </button>
          {open && (
            <span className="recording-transcript">
              {speechVersion &&
                version !== undefined &&
                !busy &&
                !saveUnconfirmed && (
                  <TranscribeRecording
                    key={`${noteId}:${mediaId}:${speechVersion}`}
                    noteId={noteId}
                    mediaId={mediaId}
                    version={speechVersion}
                    hasDraft={text.length > 0}
                    onUse={(candidate) => {
                      setReplaced(
                        text.length > 0
                          ? { text, revision: speechVersion }
                          : null,
                      );
                      setText(candidate);
                      editor.current?.focus({ preventScroll: true });
                    }}
                  />
                )}
              <label>
                <span className="sr-only">Transcript</span>
                <textarea
                  ref={editor}
                  aria-label="Transcript"
                  value={text}
                  maxLength={6000}
                  rows={4}
                  disabled={version === undefined || busy || saveUnconfirmed}
                  placeholder="Add a transcript, or keep the recording as it is."
                  onChange={(event) => {
                    setReplaced(null);
                    setText(event.target.value);
                  }}
                />
              </label>
              <span className="recording-actions">
                {replaced && replaced.revision === speechVersion && (
                  <button
                    type="button"
                    className="text-button"
                    aria-label="Undo transcript replacement"
                    disabled={busy || saveUnconfirmed}
                    onClick={() => {
                      setText(replaced.text);
                      setReplaced(null);
                      editor.current?.focus({ preventScroll: true });
                    }}
                  >
                    Undo
                  </button>
                )}
                <button
                  type="button"
                  className="text-button"
                  disabled={version === undefined || busy}
                  onClick={() => void save()}
                >
                  Save transcript
                </button>
                {onUse && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={!text.trim() || busy}
                    onClick={() => onUse(text)}
                  >
                    Use in note
                  </button>
                )}
              </span>
              {error && (
                <span role="alert" className="app-error">
                  {error}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      operation.current = null;
                      setSaveUnconfirmed(false);
                      setReplaced(null);
                      setVersion(undefined);
                      setError("");
                    }}
                  >
                    Reload saved transcript
                  </button>
                </span>
              )}
            </span>
          )}
        </>
      )}
    </span>
  );
}

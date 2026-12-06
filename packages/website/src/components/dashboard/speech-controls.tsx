"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ChevronDown, Volume2, X } from "lucide-react";
import type { SpeechTask } from "@lib/shared/speech";
import { DashboardApiError } from "@/lib/dashboard-api";
import type { AccountSettings } from "@lib/shared/account-settings";
import { SpeechKind } from "@lib/shared/speech-kind";
import {
  defaultSpeechVoice,
  speechVoices,
  type SpeechVoice,
  type SpeechVoiceId,
} from "@lib/shared/speech-voices";
import { useWorkspaceCache } from "./workspace-cache";
import { AudioPlayer } from "./audio-player";
import { VoiceChooser } from "./voice-chooser";
import { IconButton } from "./ui/button";
import { useSpeechJob, activeSpeech as active } from "./use-speech-job";
import "./speech-controls.css";

type Source = { noteId: string; version: number; mediaId?: string };
type SpeechAccount = AccountSettings & {
  speechAvailable?: { transcription: boolean; synthesis: boolean };
  speechVoices?: SpeechVoice[];
};
function useSpeechAccess(source: Source, enabled: boolean) {
  const cache = useWorkspaceCache();
  const query = useQuery({ ...cache.resource<SpeechAccount>("/me"), enabled });
  return {
    account: query.data,
    checking: query.isLoading,
    enabled:
      !!query.data?.[
        source.mediaId ? "transcriptionEnabled" : "readAloudEnabled"
      ],
    available:
      !!query.data?.speechAvailable?.[
        source.mediaId ? "transcription" : "synthesis"
      ],
  };
}
function JobControls({
  controller,
  kind,
  label,
  onStart,
}: {
  controller: ReturnType<typeof useSpeechJob>;
  kind: SpeechKind;
  label: string;
  onStart?: () => void;
}) {
  const { job, error, busy } = controller;
  const task =
    kind === SpeechKind.Transcription ? "Transcription" : "Read aloud";
  if (job?.status === "succeeded" && !error) return null;
  return (
    <span className="speech-actions">
      {active(job) ? (
        <>
          <span role="status">
            {job?.status === "pending"
              ? "Queued…"
              : kind === SpeechKind.Transcription
                ? "Transcribing…"
                : "Preparing audio…"}
          </span>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void controller.cancel()}
          >
            Cancel speech
          </button>
        </>
      ) : job?.status !== "succeeded" ? (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => {
            onStart?.();
            void controller.start();
          }}
        >
          {busy ? "Requesting…" : job ? "Try again" : label}
        </button>
      ) : null}
      {job?.status === "failed" && (
        <span role="status">
          {job.error === "speech_budget" || job.error === "inference_budget"
            ? `${task} allowance reached. Check Settings for usage and reset dates.`
            : job.error === "speech_changed"
              ? "The source or settings changed. Start again."
              : `${task} couldn’t finish. Try again.`}
        </span>
      )}
      {job?.status === "cancelled" && <span role="status">Cancelled.</span>}
      {error && (
        <span role="alert">
          {error}{" "}
          {active(job) && (
            <button
              type="button"
              className="text-button"
              onClick={controller.refresh}
            >
              Check again
            </button>
          )}
        </span>
      )}
    </span>
  );
}
function Permission({
  access,
  feature,
}: {
  access: ReturnType<typeof useSpeechAccess>;
  feature: "Recording transcription" | "Read aloud";
}) {
  return (
    <span className="speech-permission">
      {access.checking ? (
        "Checking speech…"
      ) : !access.available ? (
        `${feature} is currently unavailable.`
      ) : (
        <>
          Turn on {feature} in{" "}
          <Link href="/app/settings/models">AI preferences</Link>.
        </>
      )}
    </span>
  );
}
export function TranscribeRecording({
  noteId,
  version,
  mediaId,
  hasDraft,
  onUse,
}: Source & {
  mediaId: string;
  hasDraft: boolean;
  onUse: (text: string) => void;
}) {
  const source = { noteId, version, mediaId },
    access = useSpeechAccess(source, true),
    controller = useSpeechJob(source);
  if (!access.enabled || !access.available)
    return <Permission access={access} feature="Recording transcription" />;
  return (
    <span className="speech-transcription">
      <JobControls
        controller={controller}
        kind={SpeechKind.Transcription}
        label="Transcribe"
      />
      {controller.job?.transcript !== undefined && (
        <span className="speech-candidate">
          <span className="speech-label">Suggested transcript</span>
          <span className="speech-candidate-text">
            {controller.job.transcript || "No speech detected."}
          </span>
          <button
            type="button"
            className="text-button"
            disabled={!controller.job.transcript.trim()}
            onClick={() => {
              onUse(controller.job!.transcript!);
              controller.clear();
            }}
          >
            {hasDraft
              ? "Replace draft with transcription"
              : "Use transcription"}
          </button>
        </span>
      )}
    </span>
  );
}
export function ReadAloud({ noteId, version }: Source) {
  return (
    <ReadAloudSource
      key={`${noteId}:${version}`}
      noteId={noteId}
      version={version}
    />
  );
}
function ReadAloudSource({ noteId, version }: Source) {
  const cache = useWorkspaceCache();
  const savedReceipt = () => {
    const entry = cache.narrations.get(noteId);
    return entry?.version === version ? entry : undefined;
  };
  const [receipt, setReceipt] = useState(savedReceipt);
  const [open, setOpen] = useState(!!receipt && !receipt.collapsed);
  const trigger = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const source = { noteId, version };
  const access = useSpeechAccess(source, open);
  const [selected, setSelected] = useState<SpeechVoiceId | null>(null);
  const [remembering, setRemembering] = useState<"saved" | "saving" | "failed">(
    "saved",
  );
  const saveGeneration = useRef(0);
  const voiceId =
    selected ?? access.account?.readAloudVoiceId ?? defaultSpeechVoice;
  const receiptId = receipt?.voices[voiceId];
  const voiceName = (access.account?.speechVoices ?? speechVoices).find(
    (voice) => voice.id === voiceId,
  )?.name;
  const close = () => {
    const entry = savedReceipt();
    if (entry) entry.collapsed = true;
    setChoosing(false);
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  async function remember(value: SpeechVoiceId) {
    const generation = ++saveGeneration.current;
    if (value !== voiceId) setReceipt(savedReceipt());
    setSelected(value);
    setRemembering("saving");
    try {
      await cache.api(
        "/account/settings",
        { readAloudVoiceId: value },
        "PATCH",
      );
      if (saveGeneration.current === generation) setRemembering("saved");
    } catch {
      if (saveGeneration.current === generation) setRemembering("failed");
    }
  }
  return (
    <div className="speech-read-aloud">
      <div className="speech-header">
        <button
          type="button"
          className="text-button speech-trigger"
          ref={trigger}
          aria-expanded={open}
          onClick={() => {
            if (open) return close();
            const entry = savedReceipt();
            if (entry) entry.collapsed = false;
            setReceipt(entry);
            setOpen(true);
          }}
        >
          <Volume2 size={16} aria-hidden="true" />
          Read aloud
        </button>
        {open && (
          <span className="speech-header-actions">
            {access.enabled && (access.available || receiptId) && (
              <button
                type="button"
                className="speech-voice-trigger"
                disabled={!access.available}
                aria-label={`Change voice: ${voiceName}`}
                aria-haspopup="dialog"
                aria-expanded={choosing}
                onClick={() => setChoosing(true)}
              >
                {voiceName}
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            )}
            <IconButton label="Close read aloud" onClick={close}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          </span>
        )}
      </div>
      {open && (
        <div className="speech-panel">
          {access.account && (
            <ReadAloudVoice
              source={source}
              voiceId={voiceId}
              access={access}
              remembering={remembering}
              receiptId={receiptId}
              onDiscard={(accessLost) => {
                const entry = savedReceipt();
                if (entry && entry.voices[voiceId] === receiptId) {
                  const voices = { ...entry.voices };
                  delete voices[voiceId];
                  if (Object.keys(voices).length)
                    cache.narrations.set(noteId, { ...entry, voices });
                  else cache.narrations.delete(noteId);
                }
                setReceipt(savedReceipt());
                if (accessLost) close();
              }}
              onRetry={() => void remember(voiceId)}
              onPrepare={() => setSelected(voiceId)}
            />
          )}
          {!access.account && (
            <Permission access={access} feature="Read aloud" />
          )}
        </div>
      )}
      {open && choosing && access.enabled && access.available && (
        <VoiceChooser
          value={voiceId}
          voices={access.account?.speechVoices}
          onChange={(value) => void remember(value)}
          close={() => setChoosing(false)}
        />
      )}
    </div>
  );
}

function ReadAloudVoice({
  source,
  voiceId,
  access,
  remembering,
  receiptId,
  onDiscard,
  onRetry,
  onPrepare,
}: {
  source: Source;
  voiceId: SpeechVoiceId;
  access: ReturnType<typeof useSpeechAccess>;
  remembering: "saved" | "saving" | "failed";
  receiptId?: string;
  onDiscard: (accessLost: boolean) => void;
  onRetry: () => void;
  onPrepare: () => void;
}) {
  const voice = access.account?.speechVoices?.find(
    (entry) => entry.id === voiceId,
  );
  return (
    <>
      {remembering !== "saved" && (
        <span className="speech-remembering" role="status">
          {remembering === "saving" ? (
            "Saving voice preference…"
          ) : (
            <>
              Voice chosen for now; preference save not confirmed.{" "}
              <button type="button" className="text-button" onClick={onRetry}>
                Retry saving voice
              </button>
            </>
          )}
        </span>
      )}
      {access.enabled && receiptId ? (
        <SavedNarration
          key={receiptId}
          id={receiptId}
          voiceId={voiceId}
          onDiscard={onDiscard}
        />
      ) : !access.enabled || !access.available ? (
        <Permission access={access} feature="Read aloud" />
      ) : voice?.available ? (
        <SpeechPreparation
          key={voiceId}
          source={source}
          voice={voice}
          onPrepare={onPrepare}
        />
      ) : (
        <span className="speech-permission">
          {voice?.name ?? "This voice"} is currently unavailable.
        </span>
      )}
    </>
  );
}
function SavedNarration({
  id,
  voiceId,
  onDiscard,
}: {
  id: string;
  voiceId: SpeechVoiceId;
  onDiscard: (accessLost: boolean) => void;
}) {
  const cache = useWorkspaceCache();
  const status = useQuery({
    ...cache.resource<SpeechTask>(`/speech/${id}`),
    refetchOnMount: "always",
    retry: false,
    gcTime: 0,
  });
  const job = status.data;
  const denied =
    status.error instanceof DashboardApiError &&
    [401, 403].includes(status.error.status);
  const unavailable =
    status.isFetchedAfterMount &&
    (denied ||
      (status.error instanceof DashboardApiError &&
        [404, 410].includes(status.error.status)) ||
      (status.isSuccess &&
        !(
          job?.id === id &&
          job.kind === SpeechKind.ReadAloud &&
          job.voiceId === voiceId &&
          job.status === "succeeded" &&
          job.playable
        )));
  useEffect(() => {
    if (unavailable) onDiscard(denied);
  }, [unavailable, denied, onDiscard]);
  if (status.isError)
    return (
      <span role="alert">
        Audio status unavailable.{" "}
        <button
          type="button"
          className="text-button"
          onClick={() => void status.refetch()}
        >
          Check again
        </button>
      </span>
    );
  if (!status.isFetchedAfterMount || !job || unavailable)
    return <span role="status">Checking audio…</span>;
  return <NarrationPlayer job={job} />;
}

function NarrationPlayer({ job }: { job: SpeechTask }) {
  return (
    <AudioPlayer
      label="read-aloud audio"
      durationMs={job.durationMs}
      src={`/api/grove/speech/${job.id}/audio`}
    />
  );
}

function SpeechPreparation({
  source,
  voice,
  onPrepare,
}: {
  source: Source;
  voice: SpeechVoice;
  onPrepare: () => void;
}) {
  const controller = useSpeechJob({ ...source, voiceId: voice.id });
  const cache = useWorkspaceCache();
  const { job } = controller;
  const playable =
    job?.kind === SpeechKind.ReadAloud &&
    job.status === "succeeded" &&
    job.playable &&
    job.voiceId === voice.id;
  useEffect(() => {
    if (playable) {
      const previous = cache.narrations.get(source.noteId);
      cache.narrations.set(source.noteId, {
        version: source.version,
        voices: {
          ...(previous?.version === source.version
            ? previous.voices
            : undefined),
          [voice.id]: job.id,
        },
        collapsed: false,
      });
    }
  }, [cache, playable, job, source.noteId, source.version, voice.id]);
  if (playable)
    return (
      <>
        <span className="sr-only" role="status">
          Audio ready.
        </span>
        <NarrationPlayer job={job} />
      </>
    );
  return (
    <div className="speech-preparation-actions">
      <JobControls
        controller={controller}
        kind={SpeechKind.ReadAloud}
        label="Prepare audio"
        onStart={onPrepare}
      />
    </div>
  );
}

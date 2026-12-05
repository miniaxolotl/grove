"use client";

import {
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { PlaybackSpeed } from "./playback-speed";
import { Select } from "./ui/select";
import { claimAudio, releaseAudio } from "./audio-focus";
import "./audio-player.css";

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
const speedOptions = [0.75, 1, 1.25, 1.5, 2].map((rate) => ({
  value: String(rate),
  label: `${rate}×`,
  description: rate === 1 ? "Normal" : undefined,
}));

function timeLabel(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The source key resets playback state when a historical revision changes. */
export function AudioPlayer({
  src,
  label = "recording",
  durationMs,
}: {
  src: string;
  label?: string;
  durationMs?: number;
}) {
  return (
    <AudioPlayback key={src} src={src} label={label} durationMs={durationMs} />
  );
}

function AudioPlayback({
  src,
  label,
  durationMs = 0,
}: {
  src: string;
  label: string;
  durationMs?: number;
}) {
  const displayLabel = label.charAt(0).toUpperCase() + label.slice(1);
  const enhanced = useSyncExternalStore(
    subscribe,
    clientSnapshot,
    serverSnapshot,
  );
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const duration =
    mediaDuration ||
    (Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(false);
  const localSpeed = useState(1);
  const [rate, setRate] = useContext(PlaybackSpeed) ?? localSpeed;
  const action = playing
    ? "Pause"
    : ended
      ? "Replay"
      : position > 0
        ? "Resume"
        : "Play";
  const [error, setError] = useState("");
  const intent = useRef({ value: 0 });
  useEffect(() => {
    const element = audio.current;
    if (element) {
      element.defaultPlaybackRate = rate;
      element.playbackRate = rate;
    }
  }, [rate]);

  useEffect(() => {
    const element = audio.current;
    const pending = intent.current;
    return () => {
      pending.value++;
      element?.pause();
      if (element) {
        releaseAudio(element);
        element.removeAttribute("src");
        element.load();
      }
    };
  }, []);

  const toggle = async () => {
    const element = audio.current;
    if (!element) return;
    const request = ++intent.current.value;
    // WebKit may leave paused=false after a failed load. Retry must reload
    // that failed source rather than treating the click as Pause.
    if (!element.paused && !element.error) {
      element.pause();
      setLoading(false);
      return;
    }
    setError("");
    setLoading(true);
    // WebKit can ignore preload="none"; attach the enhanced player's source
    // synchronously with the user gesture, not while rendering a note.
    if (!element.getAttribute("src")) element.src = src;
    if (element.error) element.load();
    element.playbackRate = rate;
    if (element.ended) element.currentTime = 0;
    try {
      await element.play();
    } catch {
      if (intent.current.value === request) {
        setLoading(false);
        setError("Audio couldn’t play. Try again.");
      }
    }
  };

  return (
    <span
      className="audio-player"
      data-enhanced={enhanced}
      role="group"
      aria-label={`${displayLabel} playback`}
    >
      <audio
        ref={audio}
        controls={!enhanced}
        preload="none"
        src={enhanced ? undefined : src}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          setMediaDuration(Number.isFinite(value) && value > 0 ? value : 0);
        }}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onPlay={(event) => {
          claimAudio(event.currentTarget);
          setEnded(false);
          setPlaying(true);
        }}
        onPlaying={() => setLoading(false)}
        onWaiting={() => setLoading(true)}
        onPause={() => {
          setPlaying(false);
          setLoading(false);
        }}
        onEnded={() => {
          setEnded(true);
          setPlaying(false);
          setLoading(false);
        }}
        onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        onError={() => {
          setPlaying(false);
          setLoading(false);
          setError("Audio couldn’t load. Try again.");
        }}
      />
      <span className="audio-player-controls">
        <button
          type="button"
          className="audio-player-play"
          aria-label={`${action} ${label}`}
          title={`${action} ${label}`}
          onClick={() => void toggle()}
        >
          {playing ? (
            <Pause size={18} aria-hidden="true" />
          ) : ended ? (
            <RotateCcw size={18} aria-hidden="true" />
          ) : (
            <Play size={18} aria-hidden="true" />
          )}
        </button>
        <input
          type="range"
          className="audio-player-seek"
          aria-label={`${displayLabel} position`}
          aria-valuetext={`${timeLabel(position)} of ${duration ? timeLabel(duration) : "unknown duration"}`}
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(position, duration || 0)}
          style={
            {
              "--audio-progress": `${duration ? Math.min(100, (position / duration) * 100) : 0}%`,
            } as CSSProperties
          }
          disabled={!mediaDuration || !!error}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (audio.current) audio.current.currentTime = value;
            setPosition(value);
            setEnded(false);
          }}
        />
        <span className="audio-player-time">
          {timeLabel(position)}
          {duration > 0 && ` / ${timeLabel(duration)}`}
        </span>
        <Select
          inline
          className="audio-player-speed"
          aria-label={`Playback speed: ${rate}×`}
          options={speedOptions}
          value={String(rate)}
          onValueChange={(selected) => {
            const value = Number(selected);
            if (audio.current) audio.current.playbackRate = value;
            setRate(value);
          }}
        />
        <button
          type="button"
          className="audio-player-mute"
          aria-label={`${muted ? "Unmute" : "Mute"} ${label}`}
          title={`${muted ? "Unmute" : "Mute"} ${label}`}
          onClick={() => {
            if (audio.current) audio.current.muted = !audio.current.muted;
          }}
        >
          {muted ? (
            <VolumeX size={18} aria-hidden="true" />
          ) : (
            <Volume2 size={18} aria-hidden="true" />
          )}
        </button>
      </span>
      <span className="audio-player-status" role="status">
        {loading ? "Loading audio…" : ""}
      </span>
      {error && (
        <span className="audio-player-error" role="alert">
          {error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => void toggle()}
          >
            Retry playback
          </button>
        </span>
      )}
    </span>
  );
}

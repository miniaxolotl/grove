/** Native exception names are stable; browser/device diagnostic text is not UI. */
export function recordingErrorMessage(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Allow microphone access in your browser, or upload a PCM WAV file.";
  if (name === "NotFoundError")
    return "No microphone found. Connect one or upload a PCM WAV file.";
  if (name === "NotReadableError")
    return "Microphone unavailable. Close other recording apps or upload a PCM WAV file.";
  return "Recording unavailable. Upload a PCM WAV file instead.";
}

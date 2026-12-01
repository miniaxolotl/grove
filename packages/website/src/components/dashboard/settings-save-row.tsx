export function SettingsSaveRow({
  label,
  dirty,
  busy,
  error,
  onDiscard,
  busyMessage = "Saving…",
  saveDisabled = false,
}: {
  label: string;
  dirty: boolean;
  busy: boolean;
  error?: string;
  onDiscard: () => void;
  busyMessage?: string;
  saveDisabled?: boolean;
}) {
  return (
    <div className="settings-save-row">
      <button
        type="submit"
        className="app-button"
        disabled={busy || !dirty || saveDisabled}
      >
        {label}
      </button>
      <button
        type="button"
        className="app-button secondary"
        disabled={busy || !dirty}
        onClick={onDiscard}
      >
        Discard changes
      </button>
      <p className="settings-save-status" role="status" aria-live="polite">
        {busy
          ? busyMessage
          : error
            ? error
            : dirty
              ? "Unsaved changes"
              : "No unsaved changes"}
      </p>
    </div>
  );
}

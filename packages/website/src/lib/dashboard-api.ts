import type { ApiEnvelope } from "@lib/shared/contracts";
import { operationForRequest, type Outcome } from "./analytics-policy";
import { recordWebsiteOperation } from "./diagnostics";
import { telemetryAllowed } from "./telemetry-choice";

export class DashboardApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public path?: string,
  ) {
    super(message);
    this.name = "DashboardApiError";
  }
}

export function createDashboardApi(
  send: (url: string, init: RequestInit) => Promise<Response>,
) {
  return async function api<T>(
    path: string,
    body?: unknown,
    method?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const started = performance.now();
    const verb = method ?? (body === undefined ? "GET" : "POST");
    let outcome: Outcome = "unavailable";
    try {
      const response = await send(`/api/grove${path}`, {
        method: verb,
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          ...(!telemetryAllowed() ? { "X-Grove-Telemetry": "off" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
      if (response.status >= 500) outcome = "error";
      let result: ApiEnvelope<T> | null;
      try {
        result = (await response.json()) as ApiEnvelope<T>;
      } catch (error) {
        signal?.throwIfAborted();
        if (
          response.ok ||
          (error instanceof Error && error.name === "AbortError")
        )
          throw error;
        // A middleware/proxy error need not have Grove's JSON envelope. Keep
        // its HTTP status so auth denials cannot turn into transient retries.
        result = null;
      }
      if (!response.ok || result?.success !== true) {
        const failure = result?.success === false ? result.error : undefined;
        throw new DashboardApiError(
          typeof failure?.code === "string" ? failure.code : "unavailable",
          typeof failure?.message === "string"
            ? failure.message
            : response.status === 401
              ? "Sign in to Grove to continue"
              : response.status === 403
                ? "This request is not allowed."
                : "Grove could not complete the request",
          response.status,
          path,
        );
      }
      outcome = "success";
      return result.data;
    } finally {
      // Only a closed operation category and timing cross this boundary.
      if (!signal?.aborted)
        recordWebsiteOperation(
          operationForRequest(path, verb),
          outcome,
          performance.now() - started,
        );
    }
  };
}
export const api = createDashboardApi((url, init) => fetch(url, init));
export type { Notebook as Project } from "@lib/shared/contracts";
// These are authored UI messages, not permission to display a server's message.
// Keep the original error, code and HTTP status available to diagnostics/recovery.
const messages: Readonly<Record<string, string>> = {
  unauthorized: "Sign in again to continue.",
  account_unavailable: "This account is unavailable.",
  forbidden: "You don’t have access to this action.",
  not_found: "This item is no longer available.",
  gone: "This note was deleted.",
  not_undoable: "Deleted notes and notebooks can’t be restored here.",
  invalid_request: "Check the entered details and try again.",
  invalid_cursor: "The list changed. Start from the first page.",
  invalid_visit: "Reload this notebook.",
  rate_limited: "Please wait a moment and try again.",
  usage_limit: "Allowance reached. Check usage for the reset date.",
  storage_limit: "Note storage limit reached.",
  project_limit: "Notebook limit reached.",
  ai_busy: "Wait for current AI requests to finish.",
  inference_budget: "This feature is temporarily unavailable.",
  queue_full: "Wait for current requests to finish.",
  version_conflict: "This item changed. Review the latest version.",
  comment_limit: "Discussion limit reached.",
  note_inactive: "Restore the note before commenting.",
  thread_resolved: "Reopen the discussion before replying.",
  operation_conflict:
    "This action changed. Review its current status before trying again.",
  no_change: "There are no changes to save.",
  connection_conflict:
    "Access changed. Reopen Connections and review permissions.",
  connection_expired:
    "Connection request expired. Connect again from your agent.",
  connection_unavailable:
    "Connection request unavailable. Connect again using the same Grove account.",
  connection_in_progress:
    "Finish or cancel the pending connection in Connections.",
  connection_required: "Approve this connection in Connections.",
  connection_revoked: "This connection was revoked. Create a new connection.",
  connection_scope: "Review this connection’s notebook access in Connections.",
  context_unavailable:
    "A selected source is unavailable. Remove it or choose it again.",
  conversation_busy: "Wait for the current reply before changing sources.",
  conversation_changed: "This conversation changed. Reopen it to continue.",
  conversation_link_invalid:
    "This conversation link is invalid. Open History or start a new conversation.",
  conversation_full: "Start a new conversation to keep going.",
  daily_note_deleted: "This day’s note was deleted. Your draft wasn’t saved.",
  daily_note_exists:
    "This day already has a note. Copy any draft text you want to keep.",
  document_expired: "Upload expired. Choose the file again.",
  document_limit: "Keep at most 25 documents in a conversation.",
  document_size: "File too large. Choose a smaller file.",
  document_staging_limit:
    "Finish or remove pending uploads before adding more.",
  document_type: "Choose a supported file type.",
  documents_busy: "Files are still being attached. Wait a moment.",
  documents_changed:
    "This upload can’t resume. Remove it and choose the file again.",
  documents_not_ready:
    "Choose a readable, unsaved upload to continue in Ask Grove.",
  documents_unavailable: "File uploads are currently unavailable.",
  export_busy: "An export is already running.",
  export_unavailable: "Export expired or unavailable. Prepare a new copy.",
  exports_unavailable: "Exports are currently unavailable.",
  filing_disabled: "Notebook suggestions are unavailable. Choose a notebook.",
  import_busy: "Finish or cancel your current import first.",
  import_changed: "This import changed. Open its current status.",
  import_destination: "The destination changed. Review the import.",
  import_empty: "Select at least one note.",
  import_expired: "Import draft expired. Upload the files again.",
  import_files: "Import at most 25 files at a time.",
  import_note_limit: "Select fewer files: at most 500 notes per import.",
  import_suggestion_busy:
    "Notebook suggestions are still being prepared. Wait or choose notebooks yourself.",
  inactive_note: "Restore this note before sharing it.",
  media_changed: "The note or upload changed. Reload before trying again.",
  media_quota: "Upload storage limit reached.",
  media_file_size: "Choose a file no larger than 3 MiB.",
  media_file_type:
    "Choose a static PNG/JPEG/WebP image or PCM16 WAV recording.",
  media_reference_unavailable:
    "An attachment is unavailable. Upload it to this note before saving.",
  notebook_inactive:
    "Restore the parent notebook first or review its current state.",
  notebook_order_conflict:
    "Notebooks changed. Review their order before moving again.",
  note_order_conflict: "Review the note order and choose another position.",
  preview_changed: "This preview changed. Reopen it.",
  preview_too_long: "Shorten the action list before saving.",
  proofing_consent_required: "Review Enhanced grammar in Writing settings.",
  relationship_changed:
    "These related notes changed. Refresh before reviewing.",
  review_changed: "This review changed or expired. Preview the edit again.",
  sharing_unavailable: "Sharing is currently unavailable.",
  sources_changed: "Source notes changed. Refresh the preview.",
  speech_busy: "Wait for current audio tasks or cancel one.",
  speech_changed: "The note or audio settings changed. Start again.",
  speech_disabled: "Enable this feature in AI preferences.",
  speech_text_limit:
    "The text is too long for read aloud. Select a shorter note.",
  speech_unavailable: "Audio features are currently unavailable.",
  stale_search: "Sources changed. Search again.",
  usage_changed: "This action expired. Try again.",
  writing_cancelled: "Request cancelled. Select the sentence again.",
  writing_changed:
    "Writing settings changed. Review the sentence before trying again.",
  writing_consent_required: "Review AI writing consent first.",
  writing_permission_required: "Allow AI writing tools in Connections.",
  writing_unavailable: "Writing tools are currently unavailable.",
};

export function errorMessage(error: unknown, fallback?: string) {
  const unknown = fallback ?? "Couldn’t complete this action. Try again.";
  if (!(error instanceof DashboardApiError)) return unknown;
  if (error.status === 401) return messages.unauthorized;
  if (Object.hasOwn(messages, error.code)) return messages[error.code];
  if (error.status === 403) return messages.forbidden;
  if (error.status === 404) return messages.not_found;
  if (error.code === "unavailable" || error.status >= 500) {
    if (error.path?.startsWith("/files/"))
      return "Files are currently unavailable.";
    if (error.path?.startsWith("/speech/"))
      return "Audio features are currently unavailable.";
    if (error.path?.startsWith("/exports"))
      return "Exports are currently unavailable.";
    return fallback ?? "Temporarily unavailable. Try again.";
  }
  return unknown;
}

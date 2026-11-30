import { test } from "node:test";
import assert from "node:assert/strict";
// Exercise the real framework-bound helper at runtime without importing Next's
// global ProcessEnv augmentation into the backend TypeScript compilation.
// The website's own type check continues to own the implementation's types.
const { createDashboardApi, DashboardApiError, errorMessage } = await import(
  new URL("../../packages/website/src/lib/dashboard-api.ts", import.meta.url)
    .href
);
const { uploadMedia } = await import(
  new URL("../../packages/website/src/lib/media-upload.ts", import.meta.url)
    .href
);
import * as audio from "../../packages/website/src/lib/audio-errors.ts";

const privateDetail = "PRIVATE_CANARY provider secret SQL upstream trace";
test("ordinary errors do not render arbitrary server or native messages", () => {
  for (const error of [
    new Error(privateDetail),
    new TypeError(privateDetail),
    null,
    { message: privateDetail },
  ]) {
    assert.equal(
      errorMessage(error),
      "Couldn’t complete this action. Try again.",
    );
  }
  for (const code of ["unknown", "invalid_request", "feature_disabled"])
    assert.doesNotMatch(
      errorMessage(new DashboardApiError(code, privateDetail, 400)),
      /PRIVATE_CANARY/,
    );
});

test("known codes preserve useful domain recovery without trusting their message", () => {
  for (const [code, text] of [
    ["unauthorized", "Sign in again to continue."],
    ["document_expired", "Upload expired. Choose the file again."],
    [
      "conversation_link_invalid",
      "This conversation link is invalid. Open History or start a new conversation.",
    ],
    ["import_destination", "The destination changed. Review the import."],
    [
      "connection_conflict",
      "Access changed. Reopen Connections and review permissions.",
    ],
    [
      "filing_disabled",
      "Notebook suggestions are unavailable. Choose a notebook.",
    ],
    ["exports_unavailable", "Exports are currently unavailable."],
  ])
    assert.equal(
      errorMessage(new DashboardApiError(code, privateDetail, 400)),
      text,
    );
});

test("the API helper keeps HTTP/code diagnostics and provides contextual safe copy", async () => {
  const api = createDashboardApi(async () =>
    Response.json(
      {
        success: false,
        error: { code: "unavailable", message: privateDetail },
      },
      { status: 503 },
    ),
  );
  await assert.rejects(api("/files/search", {}), (error: unknown) => {
    assert.ok(error instanceof DashboardApiError);
    assert.ok(error instanceof Error);
    const apiError = error as Error & { status: number; code: string };
    assert.equal(apiError.status, 503);
    assert.equal(apiError.code, "unavailable");
    assert.equal(apiError.message, privateDetail);
    assert.equal(errorMessage(error), "Files are currently unavailable.");
    return true;
  });
});

test("microphone failures use native error identity without exposing exception text", () => {
  assert.equal(typeof audio.recordingErrorMessage, "function");
  for (const [name, message] of [
    [
      "NotAllowedError",
      "Allow microphone access in your browser, or upload a PCM WAV file.",
    ],
    [
      "NotFoundError",
      "No microphone found. Connect one or upload a PCM WAV file.",
    ],
    [
      "NotReadableError",
      "Microphone unavailable. Close other recording apps or upload a PCM WAV file.",
    ],
    ["UnknownError", "Recording unavailable. Upload a PCM WAV file instead."],
  ])
    assert.equal(
      audio.recordingErrorMessage(new DOMException(privateDetail, name)),
      message,
    );
});

test("direct media uploads preserve server code/status without rendering its message", async (context) => {
  context.mock.method(globalThis, "fetch", async () =>
    Response.json(
      {
        success: false,
        error: { code: "media_quota", message: privateDetail },
      },
      { status: 429 },
    ),
  );
  await assert.rejects(
    uploadMedia(
      new File(["synthetic"], "image.png", { type: "image/png" }),
      { id: "00000000-0000-4000-a000-000000000001", version: 1 },
      new AbortController().signal,
    ),
    (error: unknown) => {
      assert.ok(error instanceof DashboardApiError);
      assert.equal((error as { status: number }).status, 429);
      assert.equal((error as { code: string }).code, "media_quota");
      assert.equal(errorMessage(error), "Upload storage limit reached.");
      return true;
    },
  );
});

test("local media validation keeps an actionable file repair without sending bytes", async (context) => {
  let sent = false;
  context.mock.method(globalThis, "fetch", async () => {
    sent = true;
    throw new Error(privateDetail);
  });
  for (const [file, message] of [
    [
      new File([], "empty.png", { type: "image/png" }),
      "Choose a file no larger than 3 MiB.",
    ],
    [
      new File(["synthetic"], "file.txt", { type: "text/plain" }),
      "Choose a static PNG/JPEG/WebP image or PCM16 WAV recording.",
    ],
  ] as const) {
    await assert.rejects(
      uploadMedia(
        file,
        { id: "00000000-0000-4000-a000-000000000001", version: 1 },
        new AbortController().signal,
      ),
      (error: unknown) => {
        assert.equal(errorMessage(error), message);
        return true;
      },
    );
  }
  assert.equal(sent, false);
});

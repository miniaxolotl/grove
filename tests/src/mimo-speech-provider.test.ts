import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import * as speech from "../../lib/ai/src/speech.ts";

const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200)]);
let origin: string,
  mode = "valid";
const requests: {
  path: string;
  auth?: string;
  body: Record<string, unknown>;
}[] = [];
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  requests.push({
    path: req.url!,
    auth: req.headers.authorization,
    body: JSON.parse(Buffer.concat(chunks).toString()),
  });
  if (mode === "stall") return;
  if (mode === "credit") return res.writeHead(402).end("PRIVATE");
  res.setHeader(
    "content-type",
    mode === "mime" ? "text/html" : "application/json",
  );
  res.end(
    JSON.stringify({
      audio:
        mode === "url"
          ? "https://untrusted.invalid/audio"
          : mode === "invalid"
            ? "x"
            : `data:audio/mpeg;base64,${mp3.toString("base64")}`,
      output_format: mode === "wav" ? "wav" : "mp3",
      inference_status: {
        status: mode === "queued" ? "queued" : "succeeded",
        cost: 0.01,
      },
    }),
  );
});
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
const provider = () => {
  assert.equal(typeof speech.createMiMoSpeech, "function");
  return speech.createMiMoSpeech({
    apiKey: "fixture-deepinfra",
    baseUrl: origin,
    timeoutMs: 100,
  });
};
test("MiMo uses the native voice-design endpoint without rewriting, cloning or voice creation", async () => {
  const voice = provider();
  assert.deepEqual(
    await voice.synthesize("A short note.", AbortSignal.timeout(1000)),
    mp3,
  );
  assert.deepEqual(requests.at(-1), {
    path: "/v1/inference/XiaomiMiMo/MiMo-V2.5-tts-voicedesign",
    auth: "Bearer fixture-deepinfra",
    body: {
      text: "A short note.",
      voice: speech.miMoNarrationDescription,
      output_format: "mp3",
      stream: false,
      service_tier: "default",
      fail_fast: true,
    },
  });
  assert.notEqual(
    voice.profile,
    speech.createMiMoSpeech({ apiKey: "rotated", baseUrl: origin }).profile,
  );
  const before = requests.length;
  for (const text of ["", "x".repeat(1001)])
    await assert.rejects(voice.synthesize(text, AbortSignal.timeout(1000)), {
      code: "speech_text_limit",
      retryable: false,
    });
  assert.equal(requests.length, before);
});
test("MiMo never follows audio URLs or accepts queued, wrong-format or malformed responses", async () => {
  for (const invalid of ["url", "invalid", "queued", "wav", "mime"]) {
    mode = invalid;
    await assert.rejects(
      provider().synthesize("A note.", AbortSignal.timeout(1000)),
      { retryable: false },
    );
  }
  mode = "valid";
});
test("MiMo classifies depleted credit, bounds time and retains caller cancellation", async () => {
  mode = "credit";
  await assert.rejects(
    provider().synthesize("A note.", AbortSignal.timeout(1000)),
    { code: "provider_credit_exhausted", retryable: false },
  );
  mode = "stall";
  await assert.rejects(
    provider().synthesize("A note.", AbortSignal.timeout(1000)),
    { code: "provider_timeout" },
  );
  const reason = new Error("cancelled fixture");
  await assert.rejects(
    provider().synthesize("A note.", AbortSignal.abort(reason)),
    (error) => error === reason,
  );
  mode = "valid";
});

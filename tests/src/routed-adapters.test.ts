import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import * as ai from "@lib/ai";
import {
  generationCandidates,
  organizationSchema,
  type GenerationCandidateId,
  type RoutingEffort,
} from "@lib/shared/models";

let baseUrl: string;
const requests: Record<string, unknown>[] = [];
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  requests.push(JSON.parse(Buffer.concat(chunks).toString()));
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            tool_calls: [
              {
                function: {
                  name: "record_result",
                  arguments: '{"title":"Title","tags":[]}',
                },
              },
            ],
          },
        },
      ],
    }),
  );
});
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
const config = (id: GenerationCandidateId, effort: RoutingEffort) => ({
  id,
  effort,
  apiKey: "fixture",
  baseUrl,
  maxOutputTokens: 4096,
  timeoutMs: 1000,
  outputFormat: "tool" as const,
});

test("selected adapters preserve endpoint-specific effort values and completion reserves", async () => {
  assert.equal(
    typeof ai.createRoutedCandidateProvider,
    "function",
    "construct only selected endpoint adapters",
  );
  for (const [id, effort] of [
    ["llama-3.1-8b", "omit"],
    ["hy4-flash", "none"],
    ["inkling-2-mini", "none"],
    ["minimax-m3.1-flash", "xhigh"],
    ["minimax-m3.1-flash", "max"],
  ] as const) {
    const provider = ai.createRoutedCandidateProvider(config(id, effort));
    await provider.generate(organizationSchema, "Organize", []);
    assert.equal(requests.at(-1)?.model, generationCandidates[id].model);
    assert.equal(
      requests.at(-1)?.reasoning_effort,
      effort === "omit" ? undefined : effort,
    );
    assert.equal(requests.at(-1)?.max_completion_tokens, 4096);
  }
});

test("unsupported efforts are rejected before network dispatch, not silently omitted or clamped", () => {
  assert.equal(typeof ai.createRoutedCandidateProvider, "function");
  const before = requests.length;
  for (const [id, effort] of [
    ["llama-3.1-8b", "low"],
    ["minimax-m3.1-flash", "none"],
    ["hy4-flash", "max"],
    ["inkling-2-mini", "omit"],
  ] as const)
    assert.throws(() => ai.createRoutedCandidateProvider(config(id, effort)), {
      code: "routing_unsupported_effort",
    });
  assert.equal(requests.length, before);
});

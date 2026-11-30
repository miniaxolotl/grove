import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { createGenerationProvider, InferenceError } from "@lib/ai";
import { generationConfigSchema, organizationSchema } from "@lib/shared/models";

let respond: (response: ServerResponse) => void;
let calls = 0;
const server = createServer(async (request, response) => {
  for await (const _chunk of request) {
    /* drain fixture input */
  }
  calls++;
  respond(response);
});
let baseUrl: string;
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
const generate = (signal?: AbortSignal) =>
  createGenerationProvider(
    generationConfigSchema.parse({
      provider: "openai-compatible",
      baseUrl,
      model: "fixture",
      timeoutMs: 100,
    }),
  ).generate(organizationSchema, "Organize", [], { signal });

for (const [status, body, code, retryable, scope] of [
  [402, {}, "provider_credit_exhausted", false, "provider"],
  [
    429,
    { error: { code: "insufficient_quota", message: "PRIVATE" } },
    "provider_credit_exhausted",
    false,
    "provider",
  ],
  [401, {}, "provider_authentication", false, "provider"],
  [403, {}, "provider_authentication", false, "provider"],
  [
    429,
    { error: { message: "insufficient_quota PRIVATE" } },
    "provider_rate_limited",
    true,
    "endpoint",
  ],
  [503, {}, "provider_unavailable", true, "endpoint"],
  [400, {}, "provider_invalid_request", false, "none"],
] as const) {
  test(`transport classifies ${status}/${code} without exposing provider text`, async () => {
    respond = (response) => {
      response.statusCode = status;
      response.setHeader("Retry-After", "999999999");
      response.end(JSON.stringify(body));
    };
    await assert.rejects(generate(), (error: unknown) => {
      assert(error instanceof InferenceError);
      assert.equal(error.code, code);
      assert.equal(error.retryable, retryable);
      assert.deepEqual(error.failure, {
        scope,
        acceptance: status >= 500 ? "uncertain" : "rejected",
        retryAfterMs: retryable ? 3600000 : null,
      });
      assert(!JSON.stringify(error).includes("PRIVATE"));
      assert(!error.message.includes("PRIVATE"));
      return true;
    });
  });
}

test("unreadable error bodies keep the HTTP classification", async () => {
  respond = (response) => {
    response.statusCode = 402;
    response.end("PRIVATE".repeat(20000));
  };
  await assert.rejects(generate(), {
    code: "provider_credit_exhausted",
    retryable: false,
  });
});

test("cancellation before dispatch sends nothing", async () => {
  const before = calls;
  await assert.rejects(generate(AbortSignal.abort()), {
    code: "provider_cancelled",
    retryable: false,
    failure: { scope: "none", acceptance: "rejected", retryAfterMs: null },
  });
  assert.equal(calls, before);
});

test("timeout preserves uncertain acceptance and does not retry inside the adapter", async () => {
  respond = () => {};
  const before = calls;
  await assert.rejects(generate(), {
    code: "provider_timeout",
    retryable: true,
    failure: { scope: "endpoint", acceptance: "uncertain", retryAfterMs: null },
  });
  assert.equal(calls, before + 1);
});

test("refusal is terminal even when an otherwise valid response is returned", async () => {
  respond = (response) =>
    response.end(
      JSON.stringify({
        choices: [
          { finish_reason: "content_filter", message: { refusal: "PRIVATE" } },
        ],
      }),
    );
  await assert.rejects(generate(), {
    code: "generation_refused",
    retryable: false,
  });
});

test("usage reports reasoning tokens without exposing reasoning content or double-counting output", async () => {
  respond = (response) =>
    response.end(
      JSON.stringify({
        usage: {
          prompt_tokens: 20,
          completion_tokens: 30,
          completion_tokens_details: { reasoning_tokens: 25 },
        },
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              reasoning_content: "PRIVATE",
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
  let usage: unknown;
  const provider = createGenerationProvider(
    generationConfigSchema.parse({
      provider: "openai-compatible",
      baseUrl,
      model: "fixture",
    }),
  );
  await provider.generate(organizationSchema, "Organize", [], {
    onUsage: (value) => {
      usage = value;
    },
  });
  assert.deepEqual(usage, {
    inputTokens: 20,
    outputTokens: 30,
    reasoningTokens: 25,
  });
});

test("invalid usage remains unknown instead of being silently reported as zero", async () => {
  respond = (response) =>
    response.end(
      JSON.stringify({
        usage: { prompt_tokens: -1, completion_tokens: "unknown" },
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
  let calls = 0;
  await createGenerationProvider(
    generationConfigSchema.parse({
      provider: "minimax",
      baseUrl,
      model: "fixture",
    }),
  ).generate(organizationSchema, "Organize", [], {
    onUsage: () => {
      calls++;
    },
  });
  assert.equal(calls, 0);
});

test("partial generation usage does not assert that missing completion tokens were zero", async () => {
  respond = (response) =>
    response.end(
      JSON.stringify({
        usage: { prompt_tokens: 10 },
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
  let usage: unknown;
  await createGenerationProvider(
    generationConfigSchema.parse({
      provider: "openai-compatible",
      baseUrl,
      model: "fixture",
    }),
  ).generate(organizationSchema, "Organize", [], {
    onUsage: (value) => {
      usage = value;
    },
  });
  assert.equal(usage, undefined);
});

test("MiniMax HTTP-success credit rejection opens the provider domain, not a schema retry", async () => {
  respond = (response) =>
    response.end(
      JSON.stringify({
        base_resp: { status_code: 1008, status_msg: "PRIVATE" },
      }),
    );
  await assert.rejects(
    createGenerationProvider(
      generationConfigSchema.parse({
        provider: "minimax",
        baseUrl,
        model: "fixture",
      }),
    ).generate(organizationSchema, "Organize", []),
    {
      code: "provider_credit_exhausted",
      retryable: false,
      failure: {
        scope: "provider",
        acceptance: "rejected",
        retryAfterMs: null,
      },
    },
  );
});

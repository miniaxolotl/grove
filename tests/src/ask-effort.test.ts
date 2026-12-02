import assert from "node:assert/strict";
import { test } from "node:test";
import * as models from "@lib/shared/models";
import { conversationTurnSchema } from "@lib/shared/conversations";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createGenerationProvider } from "@lib/ai";

test("Ask accepts only semantic effort choices and preserves absent-field replay", () => {
  const input = { id: randomUUID(), query: "Garden", expectedVersion: 0 };
  assert.equal("effort" in conversationTurnSchema.parse(input), false);
  for (const effort of ["quick", "balanced", "thorough"]) {
    assert.equal(
      conversationTurnSchema.parse({ ...input, effort }).effort,
      effort,
    );
    assert.equal(
      models.askSchema.parse({ query: "Garden", effort }).effort,
      effort,
    );
  }
  for (const effort of ["high", "off", "max", "MiniMax", 1, null]) {
    assert.equal(
      conversationTurnSchema.safeParse({ ...input, effort }).success,
      false,
    );
  }
});

test("legacy Ask maps question effort without changing output limits or unsupported controls", async () => {
  const requests: {
    reasoning_effort?: string;
    max_completion_tokens: number;
    messages: { content: string }[];
  }[] = [];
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
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const config = models.generationConfigSchema.parse({
      provider: "openai-compatible",
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      model: "fixture",
      reasoningEffort: "medium",
      maxOutputTokens: 1024,
    });
    const provider = createGenerationProvider(config);
    for (const effort of ["quick", "balanced", "thorough"] as const)
      await provider.generate(models.organizationSchema, "Answer", [], {
        effort,
      });
    assert.deepEqual(
      requests.map((request) => request.reasoning_effort),
      ["low", "medium", "high"],
    );
    assert(requests.every((request) => request.max_completion_tokens === 1024));
    assert.notEqual(
      requests[0].messages[0].content,
      requests[2].messages[0].content,
    );
    await createGenerationProvider({
      ...config,
      reasoningEffort: "omit",
    }).generate(models.organizationSchema, "Answer", [], {
      effort: "thorough",
    });
    assert.equal(requests.at(-1)?.reasoning_effort, undefined);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("Ask effort maps only to supported qualified efforts within backend ceilings", () => {
  assert.equal(typeof models.resolveAskEffort, "function");
  const policy = models.generationRoutingPolicySchema.parse({});
  for (const candidate of policy.candidates) {
    const vocabulary =
      models.generationCandidates[candidate.id].effortVocabulary;
    const settings = {
      ...candidate,
      defaultEffort: vocabulary[1] ?? vocabulary[0],
      maximumEffort: vocabulary.at(-1)!,
      allowEffortIncrease: true,
    };
    const resolve = (effort?: models.AskEffort, efforts = [...vocabulary]) =>
      models.resolveAskEffort(
        settings,
        "ask_answer",
        { efforts, minimumEffort: vocabulary[0] },
        effort,
      );
    assert.equal(resolve("quick"), vocabulary[0]);
    assert.equal(resolve("balanced"), settings.defaultEffort);
    assert.equal(resolve(), settings.defaultEffort);
    assert.equal(resolve("thorough"), vocabulary.at(-1));
    assert.equal(
      models.resolveAskEffort(
        candidate,
        "ask_answer",
        { efforts: [...vocabulary], minimumEffort: vocabulary[0] },
        "thorough",
      ),
      candidate.defaultEffort,
    );
    if (vocabulary.length > 2) {
      assert.equal(
        resolve("thorough", [vocabulary[0], vocabulary[1]!]),
        vocabulary[1],
      );
      assert.equal(
        models.resolveAskEffort(
          { ...settings, maximumEffort: vocabulary[1]! },
          "ask_answer",
          { efforts: [...vocabulary], minimumEffort: vocabulary[2]! },
          "quick",
        ),
        null,
      );
    }
  }
});

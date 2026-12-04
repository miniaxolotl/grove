import { test } from "node:test";
import assert from "node:assert/strict";
import { readServerEnvironment } from "@lib/environment";
import * as runtime from "../../packages/api/src/runtime.ts";

const env = (overrides: Record<string, string> = {}) =>
  readServerEnvironment({
    DATABASE_URL: "postgresql://test:test@127.0.0.1/test",
    CURSOR_SECRET: "speech-flags-test-cursor-secret-32-characters",
    API_ORIGIN: "http://localhost:8787",
    SITE_URL: "http://localhost:3000",
    CLERK_PUBLISHABLE_KEY: "pk_test_fixture",
    CLERK_SECRET_KEY: "sk_test_fixture",
    CLERK_ISSUER: "https://clerk.example.test",
    CLERK_WEBHOOK_SIGNING_SECRET: "fixture",
    SPEECH_ENABLED: "true",
    OPENAI_API_KEY: "test-openai",
    MINIMAX_API_KEY: "test-minimax",
    ...overrides,
  });
test("MiniMax TTS cannot be registered by the old flag, opt-in or shared generation credential", async () => {
  assert.equal(typeof runtime.createSpeechProviders, "function");
  const evaluate = async () => true;
  const flagged = runtime.createSpeechProviders(
    env({ FLAGS: "fixture" }),
    true,
    true,
    evaluate,
  );
  assert.equal(flagged.synthesis?.willow, undefined);
  assert(flagged.synthesis?.reed);
  assert(flagged.transcription);
  const local = runtime.createSpeechProviders(env(), true, true);
  assert.equal(local.synthesis?.willow, undefined);
  assert.equal(
    runtime.createSpeechProviders(
      env({ MINIMAX_TTS_ENABLED: "true" }),
      true,
      true,
    ).synthesis?.willow,
    undefined,
  );
  assert.equal(
    runtime.createSpeechProviders(env({ FLAGS: "fixture" }), true, true)
      .synthesis?.willow,
    undefined,
  );
  assert.equal(
    runtime.createSpeechProviders(
      env({ FLAGS: "fixture", MINIMAX_API_KEY: "" }),
      true,
      true,
      evaluate,
    ).synthesis?.willow,
    undefined,
  );
  assert.equal(
    runtime.createSpeechProviders(
      env({ FLAGS: "fixture" }),
      true,
      false,
      evaluate,
    ).synthesis,
    undefined,
  );
  assert.deepEqual(
    runtime.createSpeechProviders(
      env({ SPEECH_ENABLED: "false", FLAGS: "fixture" }),
      true,
      true,
      evaluate,
    ),
    {},
  );
});

test("MiMo requires its own opt-in, DeepInfra credential and storage; OpenAI roles remain", async () => {
  const configured = env({
    MIMO_TTS_ENABLED: "true",
    DEEPINFRA_API_KEY: "fixture-deepinfra",
  });
  const local = runtime.createSpeechProviders(configured, true, true);
  assert(local.synthesis?.mimo);
  assert(local.synthesis.reed);
  assert(local.transcription);
  assert.equal(local.synthesis.willow, undefined);
  assert.equal(
    runtime.createSpeechProviders(
      env({ DEEPINFRA_API_KEY: "fixture-deepinfra" }),
      true,
      true,
    ).synthesis?.mimo,
    undefined,
  );
  assert.throws(
    () =>
      runtime.createSpeechProviders(
        env({ MIMO_TTS_ENABLED: "true" }),
        true,
        true,
      ),
    /mimo_speech_key_and_storage_required/,
  );
  assert.throws(
    () => runtime.createSpeechProviders(configured, true, false),
    /mimo_speech_key_and_storage_required/,
  );
  const flagged = runtime.createSpeechProviders(
    env({ FLAGS: "fixture", DEEPINFRA_API_KEY: "fixture-deepinfra" }),
    true,
    true,
    async () => false,
  );
  assert.equal(await flagged.synthesis?.mimo?.available?.(), false);
});

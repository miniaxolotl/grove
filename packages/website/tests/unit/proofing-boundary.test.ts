import { test } from "node:test";
import { expect } from "@playwright/test";
import {
  proofingRoute,
  boundedProofingBody,
  wordChoiceRoute,
} from "../../src/lib/writing/bff";

test("only website word-choice operations pass the writing proxy", () => {
  const path = "word-choices/requests/12345678-1234-4123-8123-123456789abc";
  expect(wordChoiceRoute("word-choices/consent", "GET")).toBe(true);
  expect(wordChoiceRoute("word-choices/consent", "POST")).toBe(true);
  expect(wordChoiceRoute("word-choices/requests", "POST")).toBe(true);
  expect(wordChoiceRoute(path, "GET")).toBe(true);
  expect(wordChoiceRoute(`${path}/cancel`, "POST")).toBe(true);
  for (const [wrong, method] of [
    ["word-choices/requests", "GET"],
    [path, "POST"],
    [`${path}/cancel`, "GET"],
    ["browser/writing/requests", "POST"],
    ["word-choices/consent/more", "GET"],
  ])
    expect(wordChoiceRoute(wrong!, method!)).toBe(false);
});

test("proofing methods and streamed payloads are explicitly bounded", async () => {
  expect(proofingRoute("proofing/check", "POST")).toBe(true);
  expect(proofingRoute("proofing/consent", "GET")).toBe(true);
  expect(proofingRoute("proofing/consent", "PUT")).toBe(true);
  for (const [path, method] of [
    ["proofing/check", "GET"],
    ["proofing/check/next", "POST"],
    ["proofing/consent", "POST"],
  ])
    expect(proofingRoute(path!, method!)).toBe(false);
  const oversized = new Response(new Uint8Array(16385));
  expect(await boundedProofingBody(oversized.body)).toBe(null);
  expect(await boundedProofingBody(new Response("short").body)).toBe("short");
});

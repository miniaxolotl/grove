import assert from "node:assert/strict";
import { test } from "node:test";
import {
  generationRoutingPolicySchema,
  generationTaskSchema,
} from "@lib/shared/models";

test("model overrides cover every qualified worker task without duplicate or unknown task entries", () => {
  const policy = generationRoutingPolicySchema.parse({});
  policy.candidates[1].overrides = generationTaskSchema.options.map((task) => ({
    task,
    effort: "none",
    maxOutputTokens: 256,
  }));
  assert.deepEqual(
    generationRoutingPolicySchema.parse(policy).candidates[1].overrides,
    policy.candidates[1].overrides,
  );
  policy.candidates[1].overrides.push(policy.candidates[1].overrides[0]);
  assert.equal(generationRoutingPolicySchema.safeParse(policy).success, false);
});

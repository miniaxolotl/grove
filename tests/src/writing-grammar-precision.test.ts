import { checker } from "./fixtures/harper-checker.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyWritingEdit,
  writingSettingsSchema,
} from "../../lib/shared/src/writing-core.ts";

const settings = writingSettingsSchema.parse({ spelling: false });
test("explains and repairs the reported paragraph at its exact ranges", async () => {
  const source =
    "The list of items are on the desk. She has went to the office despite feeling unwell. If I would have known about the delay, I would have left earlier. Despite of the heavy rain, the team completed the inspection. Between you and I, the proposal needs more work.";
  const { issues } = await checker.check(source, settings);
  assert.deepEqual(
    issues.map(({ original, replacements, message }) => [
      original,
      replacements,
      message,
    ]),
    [
      ["are", ["is"], "singularList"],
      ["went", ["gone"], "pastParticiple"],
      ["would have", ["had"], "pastCondition"],
      ["Despite of", ["Despite", "In spite of"], "despiteOf"],
      ["I", ["me"], "objectPronoun"],
    ],
  );
  const repaired = issues.reduceRight(
    (text, issue) => applyWritingEdit(text, issue, issue.replacements[0]),
    source,
  );
  assert.equal(
    repaired,
    "The list of items is on the desk. She has gone to the office despite feeling unwell. If I had known about the delay, I would have left earlier. Despite the heavy rain, the team completed the inspection. Between you and me, the proposal needs more work.",
  );
});

test("list agreement is limited to a singular subject", async () => {
  for (const text of [
    "A number of items are missing.",
    "The labels on the list of items are red.",
    "The index and the list of names are missing.",
    "The list of names is missing.",
  ]) {
    assert.ok(
      !(await checker.check(text, settings)).issues.some(
        (issue) => issue.message === "singularList",
      ),
      text,
    );
  }
  const text = "The list of names are missing.";
  const issue = (await checker.check(text, settings)).issues.find(
    (i) => i.original === "are",
  );
  assert.ok(issue);
  assert.equal(
    applyWritingEdit(text, issue, "is"),
    "The list of names is missing.",
  );
});
const issuesFor = async (source: string, rule: "confusion" | "redundancy") =>
  (await checker.check(source, settings)).issues.filter(
    (issue) => issue.rule === rule,
  );

for (const [rule, source] of [
  ["confusion", "After you and I met, things changed."],
  ["confusion", "My colleague from Rome and I share an office."],
  ["confusion", "My colleague from Rome and I, both musicians, performed."],
  ["confusion", "She spoke to Sam and I listened."],
  ["confusion", "The last to speak were Sam and I."],
  ["confusion", "Prices were higher then."],
  ["confusion", "If you feel better then we can leave."],
  ["confusion", "I want to know whether to report the weather or not."],
  ["confusion", "Cyclists rode by in large groups."],
  ["redundancy", "We need more smaller boxes."],
  ["redundancy", "I'll say more later."],
  ["redundancy", "Most best practices change over time."],
  ["redundancy", "They won the most best actor awards."],
] as const) {
  test(`preserves ${rule} contrast: ${source}`, async () => {
    assert.deepEqual(await issuesFor(source, rule), []);
  });
}

for (const [rule, source, corrected] of [
  [
    "confusion",
    "Keep this between you and I.",
    "Keep this between you and me.",
  ],
  [
    "confusion",
    "A gift from my mother and I.",
    "A gift from my mother and me.",
  ],
  ["confusion", "It is bigger then that.", "It is bigger than that."],
  [
    "confusion",
    "Weather or not we go depends on the roads.",
    "Whether or not we go depends on the roads.",
  ],
  ["confusion", "By in large, we agree.", "By and large, we agree."],
  ["redundancy", "She is more smarter than me.", "She is smarter than me."],
  ["redundancy", "It was the most biggest day.", "It was the biggest day."],
  ["redundancy", "We meet on a regular basis.", "We meet regularly."],
] as const) {
  test(`applies a complete ${rule} edit: ${source}`, async () => {
    const issues = await issuesFor(source, rule);
    assert.equal(issues.length, 1);
    const [issue] = issues;
    assert.equal(
      applyWritingEdit(source, issue, issue.replacements[0]),
      corrected,
    );
  });
}

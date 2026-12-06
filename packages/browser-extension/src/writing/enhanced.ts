import {
  projectWritingText,
  proofingResultSchema,
  type ProofingCheck,
} from "@lib/shared/proofing-contract";
import {
  dictionaryWordKey,
  type WritingIssue,
  type WritingSettings,
} from "./core.ts";
import { PROOFING_CONTENT_MAX } from "@lib/shared/limits";

/** Only the paragraph at the caret is eligible; never truncate and transmit a whole field. */
export function enhancedParagraph(source: string, at: number) {
  const point = Math.max(0, Math.min(source.length, at));
  if (point > PROOFING_CONTENT_MAX) return null;
  // One look-ahead unit detects a paragraph crossing the review window. Never
  // tokenize an unbounded host field or turn its truncated tail into a paragraph.
  source = source.slice(0, PROOFING_CONTENT_MAX + 1);
  const separators = [...source.matchAll(/(?:\r?\n)[\t ]*(?:\r?\n)|\u2029/gu)];
  let from = 0,
    to = source.length;
  for (const match of separators) {
    if (match.index + match[0].length <= point)
      from = match.index + match[0].length;
    else if (match.index >= point) {
      to = match.index;
      break;
    }
  }
  if (to > PROOFING_CONTENT_MAX) return null;
  const text = projectWritingText(source).text.slice(from, to);
  if (!text.trim() || text.length > 1500 || /[\p{Cs}]/u.test(text)) return null;
  return { from, to, text };
}

export async function checkEnhanced(
  source: string,
  at: number,
  revision: number,
  settings: WritingSettings,
  send: (input: ProofingCheck) => Promise<unknown>,
  eligible?: () => Promise<boolean>,
) {
  if (eligible && !(await eligible())) return { issues: [], notice: "" };
  if (at > PROOFING_CONTENT_MAX)
    return { issues: [], notice: "Text after 6,000 characters is unchecked." };
  const block = enhancedParagraph(source, at);
  if (!block)
    return {
      issues: [],
      notice: "Enhanced checks need a paragraph under 1,500 characters.",
    };
  const response = await send({
    ...(settings.locale && settings.locale !== "en-US"
      ? { locale: settings.locale }
      : {}),
    text: block.text,
    revision,
    rules: {
      ...Object.fromEntries(
        Object.entries(settings.rules).map(([key, value]) => [
          key,
          settings.grammar && value,
        ]),
      ),
      spelling: settings.spelling,
    } as ProofingCheck["rules"],
  });
  // A disabled scope does not send a paragraph and does not pretend it was checked.
  if (response === null) return { issues: [], notice: "" };
  const result = proofingResultSchema.parse(response);
  if (result.revision !== revision) throw new Error("Stale enhanced check");
  const words = new Set(settings.words.map(dictionaryWordKey));
  const issues = result.issues.flatMap((issue) => {
    if (
      issue.to <= issue.from ||
      issue.to > block.text.length ||
      block.text.slice(issue.from, issue.to) !== issue.original ||
      source.slice(block.from + issue.from, block.from + issue.to) !==
        issue.original ||
      (issue.rule === "spelling"
        ? !settings.spelling || words.has(dictionaryWordKey(issue.original))
        : !settings.grammar || !settings.rules[issue.rule])
    )
      return [];
    const from = block.from + issue.from,
      to = block.from + issue.to;
    return [{ ...issue, from, to, id: `${issue.rule}:${from}:${to}` }];
  });
  return {
    issues,
    checked: result.complete,
    notice: result.complete ? "" : "Enhanced check is incomplete.",
  };
}

/** Keep local edits first; combine alternatives only for identical original spans. */
export function mergeEnhanced(local: WritingIssue[], hosted: WritingIssue[]) {
  const kept = local.map((issue) => ({
    ...issue,
    replacements: [...issue.replacements],
  }));
  for (const issue of hosted) {
    const hit = kept.find(
      (other) => other.from < issue.to && issue.from < other.to,
    );
    if (!hit && kept.length < 50) kept.push(issue);
    else if (
      hit &&
      hit.from === issue.from &&
      hit.to === issue.to &&
      hit.original === issue.original &&
      (hit.message === issue.message ||
        (hit.message === hit.rule && issue.message === issue.rule))
    )
      hit.replacements = [
        ...new Set([
          ...hit.replacements.slice(0, 1),
          ...issue.replacements,
          ...hit.replacements,
        ]),
      ].slice(0, 3);
  }
  return kept.sort((a, b) => a.from - b.from);
}

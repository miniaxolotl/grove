import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerEvidenceKey,
  plainAnswer,
  documentLocation,
} from "../../src/lib/ask-answer";
import { reply } from "../fixtures/ask-answer";

test("manual-copy authorization keys ignore identical reads but change after evidence removal", () => {
  assert.equal(
    answerEvidenceKey(reply),
    answerEvidenceKey(structuredClone(reply)),
  );
  assert.notEqual(
    answerEvidenceKey(reply),
    answerEvidenceKey({ ...reply, stale: true }),
  );
  assert.notEqual(
    answerEvidenceKey(reply),
    answerEvidenceKey({ ...reply, sources: [] }),
  );
  assert.notEqual(
    answerEvidenceKey(reply),
    answerEvidenceKey({ ...reply, documentSources: [] }),
  );
  assert.doesNotMatch(
    answerEvidenceKey(reply),
    /HIDDEN_NOTE|HIDDEN_DOCUMENT|HIDDEN_WEB/,
  );
});

test("plain answer copies visible text and exact cited labels, never hidden evidence or URLs", () => {
  const text = plainAnswer(reply);
  assert.match(text, /Include a working example\. \[Note 1\]/);
  assert.match(text, /Review the second page\. \[Document 1\]/);
  assert.match(text, /Note 1: Review preferences · version 1/);
  assert.match(text, /Document 1: Review.pdf · pp. 2–3 · version 1/);
  assert.match(text, /Web 1: Public checklist/);
  assert.doesNotMatch(text, /CANARY|https:|Uncited private note|original/);
  assert.doesNotMatch(
    plainAnswer({
      ...reply,
      webSources: reply.webSources!.map((s) => ({ ...s, title: s.url })),
    }),
    /SIGNED_TOKEN_CANARY/,
  );
});

test("missing and mismatched revisions never produce attribution or serialize bodies", () => {
  const text = plainAnswer({
    ...reply,
    sources: reply.sources.map((s) => ({ ...s, version: 3 })),
    documentSources: [],
    webSources: [],
  });
  assert.doesNotMatch(text, /Sources|\[Note|\[Document|\[Web|CANARY/);
  assert.match(text, /Include a working example/);
});

test("partial evidence and research warnings travel with the copied answer", () => {
  const text = plainAnswer({
    ...reply,
    researchIncomplete: true,
    documentCoverage: { shown: 2, total: 7, partial: true },
    contextCoverage: {
      provided: 1,
      eligible: 9,
      partial: true,
      notebookEligible: 0,
      notebookProvided: 0,
    },
  });
  assert.match(text, /2 of 7 extracted passages/);
  assert.match(text, /Partial coverage; not a complete notebook review/);
  assert.match(text, /Web research was incomplete/);
  assert.equal(
    plainAnswer({
      message: "",
      statements: [],
      sources: [],
      proposal: null,
      webStatements: [],
    }),
    "",
  );
  assert.equal(
    documentLocation({
      filename: "Notes.txt",
      pageStart: 1,
      pageEnd: 1,
      ordinal: 2,
    }),
    "part 3",
  );
});

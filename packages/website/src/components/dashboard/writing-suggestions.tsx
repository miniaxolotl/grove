"use client";

import { useLayoutEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";
import {
  writingMessage,
  type WritingIssue,
} from "@lib/shared/writing-settings";
import { similarWritingIssues } from "@/lib/writing/editor-checks";
import { InspectorDialog } from "./ui/inspector-dialog";
import { writingCategoryLabel, type useWritingProofing } from "./note-writing";

function IssueReplacements({
  issue,
  issues,
  apply,
}: {
  issue: WritingIssue;
  issues: WritingIssue[];
  apply: (replacement: string, similar: boolean) => void;
}) {
  const alternatives = issue.replacements.map((replacement) => {
    const matching = similarWritingIssues(issues, issue, replacement).length;
    const label =
      replacement === "" ? "Delete extra word" : `Apply “${replacement}”`;
    return (
      <div key={replacement} className="grove-writing-replacement-row">
        <button
          type="button"
          className="grove-writing-replacement"
          aria-label={label}
          onClick={() => apply(replacement, false)}
        >
          {replacement || "Delete extra word"}
        </button>
        {matching > 1 && (
          <button
            type="button"
            className="text-button"
            aria-label={`Replace ${matching} matches with “${replacement}” in current suggestions`}
            onClick={() => apply(replacement, true)}
          >
            Replace {matching} matches
          </button>
        )}
      </div>
    );
  });
  return (
    <div className="grove-writing-list-replacements">
      {alternatives[0]}
      {alternatives.length > 1 && (
        <details>
          <summary>More suggestions</summary>
          {alternatives.slice(1)}
        </details>
      )}
    </div>
  );
}

/** One review surface for the current editor's local and consented hosted issues. */
export function WritingSuggestions({
  proofing,
  view,
  readOnly = false,
  preview = false,
  switchToWrite,
}: {
  proofing: ReturnType<typeof useWritingProofing>;
  view: EditorView | null;
  readOnly?: boolean;
  preview?: boolean;
  switchToWrite?: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const check = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<number | null>(null);
  const pendingJump = useRef<WritingIssue | null>(null);
  const { issues, status } = proofing;
  useLayoutEffect(() => {
    const index = pendingFocus.current;
    if (index === null) return;
    pendingFocus.current = null;
    const rows = list.current?.querySelectorAll<HTMLButtonElement>(
      "[data-writing-jump]",
    );
    (rows?.[Math.min(index, rows.length - 1)] ?? check.current)?.focus({
      preventScroll: true,
    });
  }, [issues]);
  function act(index: number, action: () => boolean) {
    if (action()) pendingFocus.current = index;
  }
  return (
    <InspectorDialog
      title="Writing suggestions"
      close={() => proofing.setListOpen(false)}
      onDismissed={() => {
        const issue = pendingJump.current;
        pendingJump.current = null;
        proofing.selectIssue(null);
        if (issue) proofing.jumpToIssue(issue);
      }}
    >
      <div className="grove-writing-review-controls">
        <p role="status">
          {readOnly
            ? "This note is read-only."
            : preview
              ? "You’re in Preview."
              : status === "checking"
                ? "Checking spelling and grammar…"
                : status === "off"
                  ? "Writing checks are off."
                  : status === "idle"
                    ? "Ready to check"
                    : status === "unavailable"
                      ? "Writing checks unavailable"
                      : `${issues.length} suggestion${issues.length === 1 ? "" : "s"}`}
        </p>
        {!readOnly && preview && switchToWrite && (
          <button type="button" className="text-button" onClick={switchToWrite}>
            Switch to Write
          </button>
        )}
        {!readOnly && !preview && status !== "off" && (
          <button
            ref={check}
            type="button"
            className="text-button"
            onClick={() => proofing.checkNow()}
          >
            {status === "unavailable"
              ? "Retry writing checks"
              : "Check writing"}
          </button>
        )}
      </div>
      {proofing.notice && (
        <p className="app-error" role="alert">
          {proofing.notice}
        </p>
      )}
      {readOnly || preview ? null : status === "off" ? (
        <p>
          <a href="/app/settings">Writing settings</a>
        </p>
      ) : (
        <>
          {proofing.enhancedStatus && (
            <p role="status">{proofing.enhancedStatus}</p>
          )}
          {issues.length === 0 && status === "ready" && (
            <p>
              {proofing.localGrammar
                ? "No suggestions in the checked text."
                : "No spelling suggestions in the checked text."}
            </p>
          )}
          {issues.length > 0 && (
            <ul ref={list} className="grove-writing-list">
              {issues.map((issue, index) => {
                const source = view?.state.doc.toString() ?? "";
                const line = view?.state.doc.lineAt(
                  Math.min(issue.from, source.length),
                );
                const contextFrom = Math.max(line?.from ?? 0, issue.from - 45);
                const contextTo = Math.min(
                  view?.state.doc.lineAt(Math.min(issue.to, source.length))
                    .to ?? source.length,
                  issue.to + 45,
                );
                const similar = similarWritingIssues(issues, issue).length;
                return (
                  <li key={issue.id} data-writing-rule={issue.rule}>
                    <div className="grove-writing-issue-heading">
                      <strong>{writingCategoryLabel(issue.rule)}</strong>
                      <button
                        type="button"
                        className="text-button"
                        data-writing-jump
                        aria-label={`Go to text · line ${line?.number ?? 1} · ${issue.original}`}
                        onClick={() => {
                          pendingJump.current = issue;
                          proofing.setListOpen(false);
                        }}
                      >
                        Go to text
                      </button>
                    </div>
                    <p className="grove-writing-excerpt">
                      {contextFrom > (line?.from ?? 0) ? "…" : ""}
                      {source.slice(contextFrom, issue.from)}
                      <mark>
                        {issue.original.trim() ? issue.original : "[space]"}
                      </mark>
                      {source.slice(issue.to, contextTo)}
                      {contextTo < (line?.to ?? source.length) ? "…" : ""}
                    </p>
                    {issue.rule !== "spelling" &&
                      issue.message !== "confusion" && (
                        <p>
                          {writingMessage(
                            issue.message,
                            proofing.settings.locale,
                          )}
                        </p>
                      )}
                    <IssueReplacements
                      issue={issue}
                      issues={issues}
                      apply={(replacement, similar) =>
                        act(index, () =>
                          proofing.applyReplacement(
                            issue,
                            replacement,
                            similar,
                            false,
                          ),
                        )
                      }
                    />
                    <div className="grove-writing-actions">
                      <button
                        type="button"
                        onClick={() =>
                          act(index, () => proofing.ignoreIssue(issue))
                        }
                      >
                        Ignore
                      </button>
                      {similar > 1 && (
                        <button
                          type="button"
                          aria-label={`Ignore ${similar} matches in current suggestions for “${issue.original}”`}
                          onClick={() =>
                            act(index, () => proofing.ignoreIssue(issue, true))
                          }
                        >
                          Ignore {similar} matches
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {issues.length >= 50 && (
            <p className="text-muted">
              Showing up to 50 suggestions. Check again after reviewing these.
            </p>
          )}
        </>
      )}
    </InspectorDialog>
  );
}

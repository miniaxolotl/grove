import type { ConversationReply } from "@lib/shared/conversations";
import { memoryTitle } from "./memory-display";

const sourceLabel = (value: string) =>
  value.replace(/https?:\/\/\S+/gi, "[link omitted]");

/** Stable across identical reads; changes when evidence is masked or replaced. */
export function answerEvidenceKey(result: ConversationReply): string {
  return JSON.stringify([
    result.stale ?? false,
    result.sources.map((source) => [source.id, source.version, source.status]),
    result.documentSources?.map((source) => [source.id, source.version]),
    result.webSources?.map((source) => [
      source.id,
      source.url,
      source.retrievedAt,
    ]),
  ]);
}

/** Plain, cited answer only: never serialize evidence bodies, proposals or URLs. */
export function plainAnswer(result: ConversationReply): string {
  const sources = new Map<string, string>();
  const paragraphs: string[] = [];
  if (result.message) paragraphs.push(result.message);
  for (const statement of result.documentStatements ?? []) {
    const refs = statement.sources.flatMap((ref) => {
      const source = result.documentSources?.find(
        (s) => s.id === ref.id && s.version === ref.version,
      );
      if (!source) return [];
      const label = `Document ${result.documentSources!.indexOf(source) + 1}`;
      sources.set(
        label,
        `${sourceLabel(source.filename)} · ${documentLocation(source)} · version ${source.version}`,
      );
      return [`[${label}]`];
    });
    paragraphs.push([statement.text, ...refs].join(" "));
  }
  for (const statement of result.statements) {
    const refs = statement.sources.flatMap((ref) => {
      const source = result.sources.find(
        (s) => s.id === ref.id && s.version === ref.version,
      );
      if (!source) return [];
      const label = `Note ${result.sources.indexOf(source) + 1}`;
      sources.set(
        label,
        `${sourceLabel(memoryTitle(source))} · version ${source.version}`,
      );
      return [`[${label}]`];
    });
    paragraphs.push([statement.text, ...refs].join(" "));
  }
  for (const statement of result.webStatements ?? []) {
    const refs = statement.urls.flatMap((url) => {
      const source = result.webSources?.find((s) => s.url === url);
      if (!source) return [];
      const label = `Web ${result.webSources!.indexOf(source) + 1}`;
      // Source labels are attribution, not portable authorization. No links:
      // even a public-looking URL can contain a signed path or query token.
      sources.set(label, sourceLabel(source.title));
      return [`[${label}]`];
    });
    paragraphs.push([statement.text, ...refs].join(" "));
  }
  if (!paragraphs.length) return "";
  if (result.documentCoverage?.partial)
    paragraphs.push(
      `Based on ${result.documentCoverage.shown} of ${result.documentCoverage.total} extracted passages.`,
    );
  if (result.contextCoverage?.partial)
    paragraphs.push(
      `Used ${result.contextCoverage.provided} of ${result.contextCoverage.eligible} selected notes. Partial coverage; not a complete notebook review.`,
    );
  if (result.researchIncomplete)
    paragraphs.push("Web research was incomplete.");
  if (sources.size)
    paragraphs.push(
      `Sources (labels only)\n${[...sources].map(([label, title]) => `${label}: ${title}`).join("\n")}`,
    );
  return paragraphs.join("\n\n");
}

export function documentLocation(source: {
  filename: string;
  pageStart: number;
  pageEnd: number;
  ordinal: number;
}) {
  return /\.pdf$/i.test(source.filename)
    ? source.pageStart === source.pageEnd
      ? `p. ${source.pageStart}`
      : `pp. ${source.pageStart}–${source.pageEnd}`
    : `part ${source.ordinal + 1}`;
}

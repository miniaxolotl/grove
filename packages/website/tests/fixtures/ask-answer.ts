import type {
  Conversation,
  ConversationReply,
} from "@lib/shared/conversations";
import { note, project } from "./workspace-fixture";

export const reply: ConversationReply = {
  message: "Here is the review plan.",
  statements: [
    {
      text: "Include a working example.",
      sources: [{ id: note.id, version: note.version }],
    },
  ],
  sources: [
    note,
    {
      ...note,
      id: "00000000-0000-4000-a000-000000000099",
      content: "HIDDEN_NOTE_CANARY",
      enrichment: { ...note.enrichment!, title: "Uncited private note" },
    },
  ],
  proposal: null,
  documentStatements: [
    {
      text: "Review the second page.",
      sources: [
        {
          id: "00000000-0000-4000-a000-000000000021",
          version: 1,
          quote: "HIDDEN_QUOTE_CANARY",
        },
      ],
    },
  ],
  documentSources: [
    {
      id: "00000000-0000-4000-a000-000000000021",
      version: 1,
      documentId: "00000000-0000-4000-a000-000000000022",
      filename: "Review.pdf",
      ordinal: 0,
      pageStart: 2,
      pageEnd: 3,
      sourceStart: 0,
      sourceEnd: 20,
      content: "HIDDEN_DOCUMENT_CANARY",
    },
  ],
  webStatements: [
    {
      text: "Check the public checklist.",
      urls: ["https://example.org/checklist?signature=SIGNED_TOKEN_CANARY"],
    },
  ],
  webSources: [
    {
      id: "web-1",
      title: "Public checklist",
      url: "https://example.org/checklist?signature=SIGNED_TOKEN_CANARY",
      text: "HIDDEN_WEB_CANARY",
      provider: "exa",
      kind: "page",
      retrievedAt: "2026-11-30T09:00:00Z",
    },
  ],
};

export function answerChat(count = 2): Conversation {
  return {
    id: "00000000-0000-4000-a000-000000000091",
    title: "Review plan and working examples",
    scope: { projectId: project.id, includePersonal: true },
    version: count,
    tools: { organize: true, exa: false, tavily: false },
    toolsVersion: 0,
    updatedAt: "2026-11-30T09:00:00Z",
    turns: Array.from({ length: count }, (_, index) => ({
      id: `00000000-0000-4000-a001-${String(index).padStart(12, "0")}`,
      question: `Review question ${index + 1}`,
      format: "plain",
      effort: "quick",
      expectedVersion: index,
      status: "ready",
      result: structuredClone(reply),
      error: null,
      createdAt: "2026-11-30T09:00:00Z",
    })),
  };
}

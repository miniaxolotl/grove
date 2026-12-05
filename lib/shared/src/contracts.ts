import { z } from "zod";
import type { Brief, Enrichment } from "./models.ts";
import { noteContentDescription } from "./note-writing.ts";
import { NOTE_CONTENT_MAX, RECALL_CONTENT_MAX } from "./limits.ts";
import { noteSorts } from "./search.ts";

export const capabilities = [
  "memory:read",
  "memory:write",
  "memory:delete",
] as const;
export const capabilitySchema = z.enum(capabilities);
export type Capability = z.infer<typeof capabilitySchema>;
export enum ConnectionAccessPreset {
  All = "all",
  ReadNotebook = "read-notebook",
  WriteNotebook = "write-notebook",
  Custom = "custom",
}
// Clerk accepts OIDC identity scopes; Grove's database grant owns memory authorization.
export const oauthScopes = ["openid", "offline_access"] as const;
export const uuidSchema = z.uuid();
export const localDateSchema = z.iso
  .date()
  .refine((date) => !date.startsWith("0000-"));
export type DailyNote =
  | { state: "empty" | "deleted" }
  | { state: "saved"; id: string };
export const operationSchema = z
  .uuid()
  .describe(
    "New UUID for this write. Reuse the same UUID and identical arguments when retrying; changed arguments require a new operation.",
  );
export const expectedVersionSchema = z
  .number()
  .int()
  .positive()
  .describe(
    "Current version returned by a fresh read of the exact target. On conflict, read again and review before making a new write; never guess a version.",
  );
export const captureSchema = z
  .enum(["explicit", "automatic"])
  .default("explicit")
  .describe(
    "Use explicit only for a user-requested save/update; use automatic for agent-initiated capture. Honor private/paused automatic-capture settings. This flag is not proof of user consent.",
  );
export const kindSchema = z
  .enum(["preference", "fact", "decision", "solution", "handoff"])
  .describe(
    "Categorize by purpose: preference, fact, decision, solution or task handoff. This is not a notebook name or topic tag.",
  );
export const sourceSchema = z
  .object({
    agent: z
      .enum(["website", "opencode", "claude", "codex", "cli", "import", "api"])
      .default("api"),
    session: z.string().max(128).optional(),
    verification: z.string().max(500).optional(),
  })
  .strict();
export const rememberSchema = z
  .object({
    operationId: operationSchema,
    id: uuidSchema.optional(),
    expectedVersion: expectedVersionSchema.optional(),
    content: z
      .string()
      .trim()
      .min(1)
      .max(NOTE_CONTENT_MAX)
      .describe(noteContentDescription),
    capture: captureSchema,
    archived: z.boolean().default(false),
    kind: kindSchema.default("fact"),
    autoKind: z.boolean().default(false),
    projectId: uuidSchema
      .nullable()
      .default(null)
      .describe(
        "Destination notebook UUID, or null for Personal. Omission defaults to Personal; use the requested or established permitted scope.",
      ),
    taskId: z.string().min(1).max(128).optional(),
    retentionDays: z.number().int().min(1).max(365).nullable().optional(),
    source: sourceSchema.default({ agent: "api" }),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.autoKind && input.kind === "handoff")
      ctx.addIssue({ code: "custom", message: "Handoff kind is explicit" });
    if (Boolean(input.id) !== Boolean(input.expectedVersion)) {
      ctx.addIssue({
        code: "custom",
        message: "Corrections require both id and expectedVersion",
      });
    }
    if (input.id && input.archived)
      ctx.addIssue({
        code: "custom",
        message: "Use the archive action for existing memories",
      });
    if ((input.kind === "handoff") !== Boolean(input.taskId)) {
      ctx.addIssue({
        code: "custom",
        message:
          "Handoffs require a stable taskId; durable memories cannot have one",
      });
    }
  });
export const listSchema = z
  .object({
    projectId: uuidSchema
      .nullable()
      .optional()
      .describe(
        "Filter by notebook UUID, or null for Personal. Omit to inspect all granted scopes; do not broaden automatic searches beyond the current scope.",
      ),
    kind: kindSchema.optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    sourceAgent: sourceSchema.shape.agent.removeDefault().optional(),
    updatedAfter: z.iso.datetime().optional(),
    sort: z.enum(noteSorts).optional(),
    lifetime: z.enum(["permanent", "ephemeral"]).optional(),
    status: z.enum(["active", "archived", "expired", "all"]).default("active"),
    query: z.string().trim().max(1000).optional(),
    searchMode: z.enum(["hybrid", "lexical"]).optional(),
    cursor: z.string().max(2048).optional(),
    limit: z.number().int().min(1).max(100).default(30),
  })
  .strict();
export const recallSchema = z
  .object({
    query: z.string().trim().max(1000).default(""),
    projectId: uuidSchema
      .nullable()
      .default(null)
      .describe(
        "Current notebook UUID, or null for Personal (the default). Other notebooks are not included; includePersonal controls additional Personal context.",
      ),
    includePersonal: z.boolean().default(true),
    taskId: z.string().max(128).optional(),
    limit: z.number().int().min(1).max(12).default(8),
    maxCharacters: z
      .number()
      .int()
      .min(256)
      .max(RECALL_CONTENT_MAX)
      .default(RECALL_CONTENT_MAX),
  })
  .strict();
export const versionSchema = z
  .object({
    operationId: operationSchema,
    expectedVersion: expectedVersionSchema,
    revision: z.number().int().positive().optional(),
    durable: z.boolean().optional(),
  })
  .strict();
export const forgetSchema = z
  .object({
    operationId: operationSchema,
    items: z
      .array(
        z
          .object({
            id: uuidSchema,
            expectedVersion: expectedVersionSchema,
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
export type Notebook = {
  id: string;
  name: string;
  identity: string;
  // Optional while older clients/servers roll forward to nested notebooks.
  parentId?: string | null;
  version?: number;
  status?: "active" | "archived";
  /** Owning-session display order. Scoped agent responses omit positions. */
  position?: number;
  /** Actual notebook creation date; older servers may omit it. */
  createdAt?: string;
};
export const projectSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    identity: z.string().trim().min(1).max(500),
    parentId: uuidSchema.nullable().optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();
export const grantSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    capabilities: z.array(capabilitySchema).min(1).max(3),
    personal: z.boolean().default(true),
    allProjects: z.boolean().default(false),
    projectIds: z.array(uuidSchema).max(100).default([]),
    expiresAt: z.iso.datetime().optional(),
    writingEnabled: z.boolean().optional(),
    sharingEnabled: z.boolean().optional(),
  })
  .strict();
export const connectionSchema = grantSchema.extend({
  clientId: z.string().min(1).max(500),
});
export const connectionUpdateSchema = grantSchema.extend({
  expectedState: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export const agentSchema = z.enum(["opencode", "claude", "codex"]);
export const agentNames = {
  opencode: "OpenCode",
  claude: "Claude Code",
  codex: "Codex",
} as const;
export const connectSchema = z
  .object({
    agent: agentSchema,
    project: projectSchema.nullable(),
  })
  .strict();
export const approveConnectSchema = grantSchema.extend({
  currentProject: z.boolean().default(true),
});
export type ConnectInput = z.infer<typeof connectSchema>;
export type ConnectApproval = z.infer<typeof approveConnectSchema>;
export type ConnectAttempt = ConnectInput & {
  id: string;
  connectionId: string;
  clientId: string | null;
  status: "pending" | "approved" | "cancelled" | "expired";
  expiresAt: string;
  projectId: string | null;
  grant: Grant;
  /** First-review values, separate so older forms cannot submit unseen permissions. */
  oauthPermissions?: { writingEnabled: boolean; sharingEnabled: boolean };
};
export type ConnectResponse = ConnectAttempt & { approvalUrl: string };
export const memorySchema = z.object({
  id: uuidSchema,
  projectId: uuidSchema.nullable(),
  content: z.string(),
  kind: kindSchema,
  autoKind: z.boolean().optional(),
  status: z.enum(["active", "archived"]),
  version: z.number().int(),
  source: sourceSchema,
  taskId: z.string().nullable(),
  retentionDays: z.number().int().nullable().optional(),
  expiresAt: z.string().nullable(),
  purgeAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  indexing: z.enum(["disabled", "pending", "ready", "failed"]),
  enrichment: z.custom<Enrichment>().optional(),
});
export type Memory = z.infer<typeof memorySchema>;
export type Remember = z.infer<typeof rememberSchema>;
export type MemoryList = z.infer<typeof listSchema>;
export type Recall = z.infer<typeof recallSchema>;
export type Grant = z.infer<typeof grantSchema>;
export type Principal = {
  accountId: string;
  subject: string;
  type: "session" | "oauth" | "key";
  connectionId?: string;
  sessionId?: string;
  sessionExpiresAt?: number;
  clientId?: string;
  issuedAt?: number;
  capabilities: Capability[];
};
export const retrievalReasons = [
  "not_configured",
  "provider_timeout",
  "provider_authentication",
  "provider_rate_limited",
  "provider_unavailable",
  "provider_invalid_response",
  "provider_cooling_down",
  "inference_budget",
  "embedding_profile_mismatch",
  "cache_capacity",
  "cache_lease_lost",
  "query_unavailable",
  "recall_limit",
  "pinned_lexical",
] as const;
export type RetrievalReason = (typeof retrievalReasons)[number];
export type RetrievalDiagnostic = {
  requested: "hybrid" | "lexical";
  executed: "hybrid" | "lexical";
  reason?: RetrievalReason;
};
export type Page<T> = {
  retrieval?: RetrievalDiagnostic;
  orderState?: string;
  usage?: import("./billing.ts").ActionUsageReceipt;
  matches?: import("./search.ts").SearchMatches;
  visit?: {
    projectId: string;
    token: string;
    from: string | null;
    ready: boolean;
  };
  items: T[];
  nextCursor: string | null;
  searchMode?: "hybrid" | "lexical";
};
export type RecallResult = {
  retrieval?: RetrievalDiagnostic;
  usage?: import("./billing.ts").ActionUsageReceipt;
  matches?: import("./search.ts").SearchMatches;
  /** A bounded excerpt is not a complete body; read the note before editing. */
  items: (Memory & {
    contentRange?: { from: number; to: number; total: number };
  })[];
  mode: "hybrid" | "lexical" | "profile";
  contentVersion: number;
  briefs?: Brief[];
};
export type ApiEnvelope<T> =
  | { success: true; data: T }
  | {
      success: false;
      error: {
        code: string;
        message: string;
        requestId?: string;
        resource?: string;
        resetAt?: string | null;
      };
    };

export class GroveError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: { resource?: string; resetAt?: string | null } & Record<
      string,
      unknown
    >,
  ) {
    super(message);
    this.name = "GroveError";
  }
}

import { z } from "zod";
import { commentLimits } from "./note-comments.ts";
import { NOTE_CONTENT_MAX } from "./limits.ts";

const version = z.number().int().positive();
const text = z.string().trim().min(1).max(commentLimits.characters);
const name = z.string().trim().min(1).max(60);
const range = z.object({
  from: z.number().int().nonnegative().max(NOTE_CONTENT_MAX),
  to: z.number().int().positive().max(NOTE_CONTENT_MAX),
});
const reply = { threadId: z.uuid(), version, operationId: z.uuid() };
export const discussionRead = z
  .object({
    action: z.literal("read"),
    threadId: z.uuid().optional(),
    page: z.number().int().min(0).max(4).default(0),
  })
  .strict();
export const discussionAction = z.discriminatedUnion("action", [
  discussionRead,
  z
    .object({
      action: z.literal("create"),
      operationId: z.uuid(),
      body: text,
      displayName: name,
      noteVersion: version,
      selection: range
        .extend({ digest: z.string().regex(/^[0-9a-f]{64}$/) })
        .nullable(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reply"),
      ...reply,
      body: text,
      displayName: name,
    })
    .strict(),
  z
    .object({
      action: z.literal("edit"),
      ...reply,
      messageId: z.uuid(),
      body: text,
    })
    .strict(),
  z
    .object({ action: z.literal("remove"), ...reply, messageId: z.uuid() })
    .strict(),
  z
    .object({ action: z.literal("resolve"), ...reply, resolved: z.boolean() })
    .strict(),
  z.object({ action: z.literal("delete"), ...reply }).strict(),
]);
export type DiscussionAction = z.infer<typeof discussionAction>;
export const discussionResult = z.object({
  permission: z.enum(["discuss", "comment"]),
  signedIn: z.boolean(),
  session: z.string().optional(),
  owner: z.boolean(),
  noteVersion: version,
  threads: z
    .array(
      z.object({
        id: z.uuid(),
        version,
        resolved: z.boolean(),
        opening: z.string(),
        excerpt: z.string().nullable(),
        range: range.nullable(),
      }),
    )
    .max(commentLimits.threads),
  threadId: z.uuid().nullable(),
  messages: z
    .array(
      z.object({
        id: z.uuid(),
        body: z.string().nullable(),
        displayName: z.string().nullable(),
        createdAt: z.string(),
        mine: z.boolean(),
      }),
    )
    .max(20),
  hasMore: z.boolean(),
  page: z.number().int().nonnegative(),
});
export type DiscussionResult = z.infer<typeof discussionResult>;

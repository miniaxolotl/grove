import { z } from "zod";
import { NOTE_CONTENT_MAX } from "./limits.ts";

export const commentLimits = { threads: 100, messages: 100, characters: 4000 };
export const commentPageSize = 20;
export const commentPageQuery = z
  .object({
    page: z.coerce
      .number()
      .int()
      .min(0)
      .max(Math.ceil(commentLimits.messages / commentPageSize) - 1)
      .default(0),
    version: z.coerce.number().int().positive().optional(),
  })
  .strict();
const body = z.string().trim().min(1).max(commentLimits.characters);
const version = z.number().int().positive();
const selection = z
  .object({
    from: z.number().int().min(0).max(NOTE_CONTENT_MAX),
    to: z.number().int().positive().max(NOTE_CONTENT_MAX),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const operation = { operationId: z.uuid() };
const target = { ...operation, threadId: z.uuid(), threadVersion: version };
const passage = { noteVersion: version, selection };
export const commentMutationSchema = z.discriminatedUnion("action", [
  z
    .object({ ...operation, action: z.literal("create"), ...passage, body })
    .strict(),
  z.object({ ...target, action: z.literal("reply"), body }).strict(),
  z
    .object({ ...target, action: z.literal("edit"), messageId: z.uuid(), body })
    .strict(),
  z
    .object({
      ...target,
      action: z.literal("delete-reply"),
      messageId: z.uuid(),
    })
    .strict(),
  z
    .object({ ...target, action: z.literal("resolve"), resolved: z.boolean() })
    .strict(),
  z.object({ ...target, action: z.literal("reattach"), ...passage }).strict(),
  z.object({ ...target, action: z.literal("delete") }).strict(),
]);
export type CommentMutation = z.infer<typeof commentMutationSchema>;
const thread = z.object({
  id: z.uuid(),
  version,
  resolved: z.boolean(),
  excerpt: z.string(),
  opening: z.string().optional(),
  range: selection
    .omit({ digest: true })
    .refine(({ from, to }) => from < to)
    .nullable(),
});
const message = z.object({ id: z.uuid(), body: z.string(), root: z.boolean() });
export const commentIndexSchema = z.object({
  noteVersion: version,
  threads: z.array(thread).max(commentLimits.threads),
});
export const commentPageSchema = z.object({
  messages: z.array(message).max(commentPageSize),
  hasMore: z.boolean(),
});
export type CommentThread = z.infer<typeof thread>;
export type CommentIndex = z.infer<typeof commentIndexSchema>;
export type CommentMessage = z.infer<typeof message>;
export type CommentPage = z.infer<typeof commentPageSchema>;

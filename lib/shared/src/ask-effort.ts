import { z } from "zod";

/** Public question choices, never provider identities or unbounded budgets. */
export const askEffortSchema = z.enum(["quick", "balanced", "thorough"]);
export type AskEffort = z.infer<typeof askEffortSchema>;

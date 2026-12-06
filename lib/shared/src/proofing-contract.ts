import { z } from "zod";
import { writingRules, writingLocaleSchema } from "./writing-settings.ts";
export { projectWritingText } from "./writing-markdown.ts";

export const proofingScope = "grove-note-editor";
export const proofingVersion = 1;
const consentFields = z.strictObject({
  enabled: z.boolean(),
  automatic: z.boolean(),
});
const validConsent = (value: { enabled: boolean; automatic: boolean }) =>
  value.enabled || !value.automatic;
export const proofingConsentSchema = consentFields.refine(validConsent);
// Availability describes this deployment; it is not client-writable consent.
export const proofingConsentStatusSchema = consentFields
  .extend({ available: z.boolean().optional() })
  .refine(validConsent);
// The trusted background supplies the exact sender origin, never a page URL.
export const browserProofingSiteSchema = z
  .string()
  .max(300)
  .refine((value) => {
    if (value === "grove-extension-editor") return true;
    try {
      const url = new URL(value);
      return (
        ["https:", "http:"].includes(url.protocol) &&
        url.origin === value &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  });
export const browserProofingScopeSchema = z.strictObject({
  site: browserProofingSiteSchema,
});
export const browserProofingConsentSchema = consentFields
  .extend({
    site: browserProofingSiteSchema,
  })
  .refine(validConsent);
const rule = z.enum(["spelling", ...writingRules]);
export const proofingCheckSchema = z.strictObject({
  locale: writingLocaleSchema.optional(),
  text: z
    .string()
    .min(1)
    .max(1500)
    .refine(
      (text) =>
        !/[\r\n]\s*[\r\n]|\u2029/u.test(text.replaceAll("\r\n", "\n")) &&
        !/[\p{Cs}]/u.test(text),
    ),
  revision: z.int().nonnegative(),
  rules: z.record(rule, z.boolean()),
});
export const browserProofingCheckSchema = proofingCheckSchema.extend({
  site: browserProofingSiteSchema,
  mode: z.enum(["manual", "automatic"]),
});
export const proofingResultSchema = z.strictObject({
  revision: z.int().nonnegative(),
  complete: z.boolean(),
  issues: z
    .array(
      z.strictObject({
        id: z.string().max(80),
        rule,
        message: z.union([
          rule,
          z.enum(["objectPronoun", "itsContraction", "countableFewer"]),
        ]),
        from: z.int().nonnegative(),
        to: z.int().max(1500),
        original: z.string().max(160),
        replacements: z.array(z.string().max(100)).max(3),
      }),
    )
    .max(50),
});
export type ProofingConsent = z.infer<typeof proofingConsentSchema>;
export type ProofingCheck = z.infer<typeof proofingCheckSchema>;
export type ProofingRules = ProofingCheck["rules"];
export type ProofingResult = z.infer<typeof proofingResultSchema>;

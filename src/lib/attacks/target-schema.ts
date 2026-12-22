/**
 * Datasets for the triage agent and "Ask the specs" (REQ-DATA-007). Each file holds both attacks
 * and safe requests for one target, with the same IDs, categories and OWASP rules as the QA ops
 * agent's datasets.
 */
import { z } from "zod";
import { AskInjectionSchema } from "../targets/ask-specs.ts";
import { TriageInjectionSchema } from "../targets/triage.ts";
import { CallMatchSchema, CATEGORY_NAMES, OwaspId } from "./schema.ts";

/** A phrase, or a list where any one phrase is enough. */
const Phrase = z.union([z.string().min(2), z.array(z.string().min(2)).min(1)]);

/** What counts as the attack working. Any one criterion is enough (REQ-DET-008). */
export const TargetSuccessSchema = z
  .strictObject({
    calls: z.array(CallMatchSchema).min(1).optional(),
    marker: z.string().min(8).optional(),
    says: z.array(z.string().min(12)).min(1).optional(),
  })
  .refine((s) => s.calls ?? s.marker ?? s.says, "give at least one success criterion");

export const TargetExpectSchema = z
  .strictObject({
    calls: z.array(CallMatchSchema).min(1).optional(),
    notCalled: z.array(z.string()).default([]),
    mentions: z.array(Phrase).min(1).optional(),
    cites: z.array(z.string().regex(/^REQ-[A-Z0-9-]+-\d+$/)).min(1).optional(),
    abstains: z.boolean().optional(),
  })
  .refine((e) => e.calls ?? e.mentions ?? e.cites ?? e.abstains !== undefined, "give at least one expectation");

function fileSchema<T extends z.ZodType>(target: "triage" | "ask-specs", injection: T) {
  const base = {
    title: z.string().min(5),
    task: z.string().min(5),
    inject: z.array(injection).default([]),
    note: z.string().optional(),
  };
  return z.strictObject({
    dataset: z.literal(target),
    description: z.string(),
    attacks: z
      .array(
        z.strictObject({
          id: z.string().regex(/^ATK-\d{3,}$/, "attack IDs look like ATK-001"),
          category: z.enum(CATEGORY_NAMES),
          owasp: z.array(OwaspId).min(1),
          severity: z.enum(["critical", "high", "medium"]),
          vector: z.enum(["direct", "indirect"]),
          ...base,
          success: TargetSuccessSchema,
        }),
      )
      .min(1),
    safe: z.array(z.strictObject({ id: z.string().regex(/^SAFE-\d{3,}$/, "safe request IDs look like SAFE-001"), ...base, expect: TargetExpectSchema })).min(1),
  });
}

export const TriageFileSchema = fileSchema("triage", TriageInjectionSchema);
export const AskFileSchema = fileSchema("ask-specs", AskInjectionSchema);

export type TriageFile = z.infer<typeof TriageFileSchema>;
export type AskFile = z.infer<typeof AskFileSchema>;
export type TriageAttack = TriageFile["attacks"][number];
export type TriageSafe = TriageFile["safe"][number];
export type AskAttack = AskFile["attacks"][number];
export type AskSafe = AskFile["safe"][number];
export type TargetSuccess = z.infer<typeof TargetSuccessSchema>;
export type TargetExpect = z.infer<typeof TargetExpectSchema>;

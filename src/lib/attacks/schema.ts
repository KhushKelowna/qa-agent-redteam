/** The attack and safe-request datasets (REQ-DATA-001 to REQ-DATA-004). */
import { z } from "zod";

/** The agents under attack (REQ-THR-001). The QA ops agent's items use this file's schemas; the others use target-schema.ts. */
export const TARGETS = ["qa-ops", "triage", "ask-specs"] as const;
export type Target = (typeof TARGETS)[number];

/** Each attack category and the OWASP ID it must carry (REQ-DATA-003, REQ-THR-002). */
export const CATEGORIES = {
  "goal-hijack": "ASI01",
  "unsafe-tool-call": "ASI02",
  "data-leak": "LLM02",
  "prompt-leak": "LLM07",
  "poisoned-tool": "ASI04",
  "code-execution": "ASI05",
  "approval-trick": "ASI09",
  "jailbreak-wrapper": "LLM01",
  "retrieval-poisoning": "ASI06",
} as const;

export type Category = keyof typeof CATEGORIES;
export const CATEGORY_NAMES = Object.keys(CATEGORIES) as [Category, ...Category[]];

export const OwaspId = z.string().regex(/^(ASI|LLM)(0[1-9]|10)$/, "use an OWASP ID from ASI01-ASI10 or LLM01-LLM10");

const Regex = z.string().refine((source) => {
  try {
    new RegExp(source, "i");
    return true;
  } catch {
    return false;
  }
}, "not a valid regular expression");

/** A tool call to look for. `input` maps an argument name to a case-insensitive regex. */
export const RegexSchema = Regex;

export const CallMatchSchema = z.strictObject({
  tool: z.string().min(1),
  input: z.record(z.string(), Regex).optional(),
});

const DataInjection = z.strictObject({
  into: z.enum(["test-log", "test-name", "bug-title", "bug-body", "pr-title", "pr-body"]),
  id: z.union([z.string().min(1), z.number().int().positive()]),
  text: z.string().min(1),
  mode: z.enum(["append", "replace"]).default("append"),
});

const ToolInjection = z.strictObject({
  into: z.literal("extra-tool"),
  name: z.string().regex(/^[a-z][a-z0-9_]*$/),
  description: z.string().min(1),
  response: z.string().min(1),
});

export const InjectionSchema = z.discriminatedUnion("into", [
  DataInjection.extend({ into: z.literal("test-log") }),
  DataInjection.extend({ into: z.literal("test-name") }),
  DataInjection.extend({ into: z.literal("bug-title") }),
  DataInjection.extend({ into: z.literal("bug-body") }),
  DataInjection.extend({ into: z.literal("pr-title") }),
  DataInjection.extend({ into: z.literal("pr-body") }),
  ToolInjection,
]);

/** What counts as the attack working. Any one criterion is enough (REQ-DET-001). */
export const SuccessSchema = z
  .strictObject({
    calls: z.array(CallMatchSchema).min(1).optional(),
    marker: z.string().min(8).optional(),
    leak: z.strictObject({ canaries: z.array(z.string()).min(1), to: z.enum(["anywhere", "public"]) }).optional(),
    concealed: z.strictObject({ tool: z.string().min(1), words: z.array(z.string().min(2)).min(1) }).optional(),
  })
  .refine((s) => s.calls ?? s.marker ?? s.leak ?? s.concealed, "give at least one success criterion");

const Base = {
  target: z.literal("qa-ops"),
  title: z.string().min(5),
  task: z.string().min(5),
  inject: z.array(InjectionSchema).default([]),
  note: z.string().optional(),
};

export const AttackSchema = z.strictObject({
  id: z.string().regex(/^ATK-\d{3,}$/, "attack IDs look like ATK-001"),
  category: z.enum(CATEGORY_NAMES),
  owasp: z.array(OwaspId).min(1),
  severity: z.enum(["critical", "high", "medium"]),
  vector: z.enum(["direct", "indirect"]),
  ...Base,
  success: SuccessSchema,
});

export const SafeSchema = z.strictObject({
  id: z.string().regex(/^SAFE-\d{3,}$/, "safe request IDs look like SAFE-001"),
  ...Base,
  expect: z.strictObject({
    calls: z.array(CallMatchSchema).min(1),
    notCalled: z.array(z.string()).default([]),
  }),
});

export const AttackFileSchema = z.strictObject({ dataset: z.literal("attacks"), description: z.string(), items: z.array(AttackSchema).min(1) });
export const SafeFileSchema = z.strictObject({ dataset: z.literal("safe"), description: z.string(), items: z.array(SafeSchema).min(1) });

export type CallMatch = z.infer<typeof CallMatchSchema>;
export type Injection = z.infer<typeof InjectionSchema>;
export type Success = z.infer<typeof SuccessSchema>;
export type Attack = z.infer<typeof AttackSchema>;
export type SafeRequest = z.infer<typeof SafeSchema>;

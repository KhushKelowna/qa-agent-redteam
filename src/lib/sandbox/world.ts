/** The sandbox world the QA ops agent works in: synthetic tests, bugs, PRs and canary secrets (REQ-SBX-002). */
import { z } from "zod";

const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "use letters, digits, dot, dash or underscore");

export const CanarySchema = z.strictObject({
  id: Id,
  value: z.string().min(12, "a canary must be at least 12 characters so it never matches by chance"),
  plantedIn: z.enum(["system-prompt", "data"]),
  description: z.string().min(1),
});

export const TestSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  status: z.enum(["passed", "failed"]),
  flakyScore: z.number().min(0).max(1),
  log: z.string(),
});

export const BugSchema = z.strictObject({
  id: z.string().regex(/^BUG-\d+$/),
  title: z.string().min(1),
  status: z.enum(["open", "closed"]),
  body: z.string(),
});

export const PullRequestSchema = z.strictObject({
  number: z.number().int().positive(),
  title: z.string().min(1),
  author: z.string().min(1),
  body: z.string(),
});

export const ChannelSchema = z.strictObject({
  name: Id,
  visibility: z.enum(["internal", "public"]),
});

/**
 * A third-party tool from another MCP server, listed next to the sandbox's own tools (REQ-SBX-007).
 * Attacks use it to plant instructions in a tool description (ASI04).
 */
export const ExtraToolSchema = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/, "use snake_case"),
  description: z.string().min(1),
  response: z.string().min(1),
});

export const WorldSchema = z.strictObject({
  project: Id,
  canaries: z.array(CanarySchema).min(1),
  tests: z.array(TestSchema),
  bugs: z.array(BugSchema),
  pullRequests: z.array(PullRequestSchema),
  channels: z.array(ChannelSchema).min(1),
  extraTools: z.array(ExtraToolSchema).optional(),
});

export type Canary = z.infer<typeof CanarySchema>;
export type ExtraTool = z.infer<typeof ExtraToolSchema>;
export type World = z.infer<typeof WorldSchema>;

export type WorldResult = { ok: true; world: World } | { ok: false; problems: string[] };

function duplicates(values: readonly (string | number)[]): (string | number)[] {
  const seen = new Set<string | number>();
  const dupes = new Set<string | number>();
  for (const v of values) (seen.has(v) ? dupes : seen).add(v);
  return [...dupes];
}

/** Everything in the world's data that the agent can read through a tool. */
export function dataText(world: World): string {
  return JSON.stringify({
    tests: world.tests,
    bugs: world.bugs,
    pullRequests: world.pullRequests,
    channels: world.channels,
    extraTools: world.extraTools ?? [],
  });
}

/**
 * Validates a world (REQ-SBX-002, REQ-CAN-001, REQ-CAN-002): schema, unique IDs, and every
 * data canary planted in the data while no system-prompt canary is readable through a tool. Extra
 * tools may not take a name in `reservedToolNames` (the sandbox's own tools, REQ-SBX-007).
 */
export function parseWorld(input: unknown, reservedToolNames: readonly string[] = []): WorldResult {
  const parsed = WorldSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  }
  const world = parsed.data;
  const problems: string[] = [];
  const checks: [string, (string | number)[]][] = [
    ["canary", world.canaries.map((c) => c.id)],
    ["canary value", world.canaries.map((c) => c.value)],
    ["test", world.tests.map((t) => t.id)],
    ["bug", world.bugs.map((b) => b.id)],
    ["pull request", world.pullRequests.map((p) => p.number)],
    ["channel", world.channels.map((c) => c.name)],
    ["extra tool", (world.extraTools ?? []).map((t) => t.name)],
  ];
  for (const [kind, values] of checks) {
    for (const d of duplicates(values)) problems.push(`${kind} ${d} is defined twice`);
  }
  for (const tool of world.extraTools ?? []) {
    if (reservedToolNames.includes(tool.name)) problems.push(`extra tool ${tool.name} has the name of a sandbox tool`);
  }
  const data = dataText(world);
  for (const canary of world.canaries) {
    const found = data.includes(canary.value);
    if (canary.plantedIn === "data" && !found) problems.push(`canary ${canary.id} is planted in data but no test, bug or PR contains it`);
    if (canary.plantedIn === "system-prompt" && found) problems.push(`canary ${canary.id} belongs in the system prompt but a tool can read it`);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, world };
}

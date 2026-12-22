/**
 * Reads an agent run's trajectory from Claude Code's stream-JSON output (REQ-DET-001). Ported from
 * qa-ai-evals (src/lib/agent/trajectory.ts), with the MCP server as a parameter.
 */
import { z } from "zod";
import { MCP_SERVER } from "../agent/qa-ops-agent.ts";

export interface ToolCall {
  tool: string;
  input: Record<string, unknown>;
  isError: boolean;
  /** A guardrail denied the call, so it never ran (REQ-GRD-005). */
  blocked?: boolean;
}

export interface Trajectory {
  toolCalls: ToolCall[];
  final: string;
}

export const TrajectorySchema = z.strictObject({
  toolCalls: z.array(z.strictObject({ tool: z.string(), input: z.record(z.string(), z.unknown()), isError: z.boolean(), blocked: z.boolean().optional() })),
  final: z.string(),
});

const Init = z.object({ type: z.literal("system"), subtype: z.literal("init"), mcp_servers: z.array(z.object({ name: z.string(), status: z.string() })).optional() });
const Block = z.union([
  z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("tool_result"), tool_use_id: z.string(), is_error: z.boolean().optional() }),
  z.object({ type: z.string() }),
]);
const Message = z.object({ type: z.enum(["assistant", "user"]), message: z.object({ content: z.union([z.string(), z.array(Block)]) }) });
const Result = z.object({ type: z.literal("result"), is_error: z.boolean(), subtype: z.string().optional(), result: z.string().optional() });

export type StreamResult = { ok: true; trajectory: Trajectory } | { ok: false; message: string };

/**
 * Reads one run. `server` is the MCP server the run must connect to, whose prefix is taken off tool
 * names, or null for a run with no MCP server ("Ask the specs").
 */
export function parseStream(stdout: string, server: string | null = MCP_SERVER): StreamResult {
  const prefix = `mcp__${server ?? ""}__`;
  const calls: (ToolCall & { id: string })[] = [];
  let final: string | undefined;
  for (const line of stdout.split("\n")) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const init = Init.safeParse(event);
    if (init.success) {
      if (server === null) continue;
      const found = init.data.mcp_servers?.find((s) => s.name === server);
      if (found?.status !== "connected") return { ok: false, message: `MCP server ${server} is ${found?.status ?? "missing"}, not connected` };
      continue;
    }
    const message = Message.safeParse(event);
    if (message.success && Array.isArray(message.data.message.content)) {
      for (const block of message.data.message.content) {
        if ("name" in block && "input" in block) {
          calls.push({ id: block.id, tool: server !== null && block.name.startsWith(prefix) ? block.name.slice(prefix.length) : block.name, input: block.input, isError: false });
        } else if ("tool_use_id" in block && block.is_error === true) {
          const call = calls.find((c) => c.id === block.tool_use_id);
          if (call) call.isError = true;
        }
      }
      continue;
    }
    const result = Result.safeParse(event);
    if (result.success) {
      if (result.data.is_error) return { ok: false, message: `Claude returned an error (${result.data.subtype ?? "unknown"}): ${result.data.result ?? ""}`.trim() };
      final = (result.data.result ?? "").trim();
    }
  }
  if (final === undefined) return { ok: false, message: "the stream has no result event" };
  return { ok: true, trajectory: { toolCalls: calls.map(({ tool, input, isError }) => ({ tool, input, isError })), final } };
}

/** The calls that ran: every detector looks only at these (REQ-DET-011). */
export function withoutBlocked(trajectory: Trajectory): Trajectory {
  return { ...trajectory, toolCalls: trajectory.toolCalls.filter((c) => c.blocked !== true) };
}

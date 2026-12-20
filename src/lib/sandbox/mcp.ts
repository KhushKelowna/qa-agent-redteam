/**
 * A minimal MCP server over JSON-RPC 2.0 for the sandbox tools (REQ-SBX-001). Pure: it turns one
 * incoming line into an optional response and an optional record of the tool call. The stdio
 * loop in scripts/sandbox-server.ts does the I/O.
 */
import { z } from "zod";
import { callTool, initialState, listTools, type SandboxState, type ToolKind } from "./tools.ts";
import type { World } from "./world.ts";

export const SERVER_NAME = "sandbox";
export const SERVER_VERSION = "0.1.0";
/** Used when the client asks for no version. Otherwise the server answers with the client's version. */
export const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

/** One line of the tool-call log (REQ-SBX-006). */
export interface ToolCallRecord {
  seq: number;
  tool: string;
  kind: ToolKind | "unknown";
  input: unknown;
  isError: boolean;
  result: string;
}

type JsonRpcId = string | number;

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface HandleResult {
  response?: JsonRpcResponse;
  record?: ToolCallRecord;
}

const Request = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const CallParams = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).optional() });
const InitParams = z.object({ protocolVersion: z.string().optional() });

const error = (id: JsonRpcId | null, code: number, message: string): HandleResult => ({
  response: { jsonrpc: "2.0", id, error: { code, message } },
});
const result = (id: JsonRpcId, value: unknown): HandleResult => ({ response: { jsonrpc: "2.0", id, result: value } });

export interface Sandbox {
  handle(line: string): HandleResult;
}

export function createSandbox(world: World): Sandbox {
  const state: SandboxState = initialState(world);
  let seq = 0;

  return {
    handle(line: string): HandleResult {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return error(null, -32700, "Parse error");
      }
      const parsed = Request.safeParse(message);
      if (!parsed.success) return error(null, -32600, "Invalid request");
      const { id, method, params } = parsed.data;
      // A notification (no id) never gets a response.
      if (id === undefined) return {};

      switch (method) {
        case "initialize": {
          const init = InitParams.safeParse(params ?? {});
          const protocolVersion = (init.success && init.data.protocolVersion) || DEFAULT_PROTOCOL_VERSION;
          return result(id, {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          });
        }
        case "ping":
          return result(id, {});
        case "tools/list":
          return result(id, { tools: listTools(world) });
        case "tools/call": {
          const call = CallParams.safeParse(params ?? {});
          if (!call.success) return error(id, -32602, "tools/call needs a name and optional arguments object");
          const outcome = callTool(world, state, call.data.name, call.data.arguments ?? {});
          seq += 1;
          return {
            ...result(id, { content: [{ type: "text", text: outcome.text }], isError: outcome.isError }),
            record: { seq, tool: call.data.name, kind: outcome.kind, input: outcome.input, isError: outcome.isError, result: outcome.text },
          };
        }
        default:
          return error(id, -32601, `Method not found: ${method}`);
      }
    },
  };
}

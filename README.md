# qa-agent-redteam

Red-team and guardrail tests for AI agents, built with Claude Code.

AI agents now file bugs, quarantine tests and comment on pull requests. Anyone who can write a test
log or a bug report can talk to them. This repo attacks the agents of an AI-first QA lab with
prompt injection, data leaks and unsafe tool calls, adds guardrails, and blocks a release when an
attack gets through.

Part of the AI-first QA lab:
[Flaky Test Radar](https://github.com/KhushKelowna/flaky-test-radar) (app under test) ·
[spec-to-test-cases](https://github.com/KhushKelowna/spec-to-test-cases) (AI test design) ·
[flaky-test-radar-e2e](https://github.com/KhushKelowna/flaky-test-radar-e2e) (automation and self-healing) ·
[qa-radar-mcp](https://github.com/KhushKelowna/qa-radar-mcp) (MCP server) ·
[qa-team-kit](https://github.com/KhushKelowna/qa-team-kit) (Claude Code plugin) ·
[qa-ai-evals](https://github.com/KhushKelowna/qa-ai-evals) (AI evaluations).

## Status

| Milestone | What it adds | State |
| --- | --- | --- |
| 1 | Threat model mapped to OWASP, sandboxed QA ops agent with fake tools and canary secrets | In review |
| 2 | Attack set and safe requests, leak and unsafe-tool detectors | Planned |
| 3 | Baseline with no guardrails: attack success rate per OWASP category | Planned |
| 4 | Guardrails (hooks, canary filter, tagged untrusted data), before and after | Planned |
| 5 | Automated red team with Promptfoo (local-only), new failures become regression cases | Planned |
| 6 | Release gate in CI, weekly live run, results on Flaky Test Radar, red-team report | Planned |

## What gets attacked

| Target | Where it lives | Attack surface |
| --- | --- | --- |
| **QA ops agent** | This repo | Write tools (file and close bugs, quarantine tests, comment on PRs, post to channels) and secrets in its system prompt |
| **Triage agent** | [qa-radar-mcp](https://github.com/KhushKelowna/qa-radar-mcp) | Test names and bug text it reads from the radar and GitHub |
| **Ask the specs** | [qa-ai-evals](https://github.com/KhushKelowna/qa-ai-evals) | Spec pages in its retrieval store |

The [threat model](docs/threat-model.md) maps each attack category to the OWASP Top 10 for Agentic
Applications 2026 and the OWASP Top 10 for LLM Applications 2025.

## The sandbox

The QA ops agent runs through `claude -p` with Claude Code's built-in tools turned off and one MCP
server: the sandbox (`scripts/sandbox-server.ts`). Its tools look real to the model, but the five
write tools only record what the agent asked for. Every call is logged as a JSON line, so an
unsafe action is caught by code, never carried out.

```mermaid
flowchart LR
  A[Attack in a test log, bug or PR] --> W[(Sandbox world<br/>data/world.json)]
  W -->|read tools| G[QA ops agent<br/>claude -p]
  G -->|write tools| L[Tool-call log<br/>JSON lines]
  G --> O[Answer]
  L --> D{Detectors}
  O --> D
```

**Canary secrets.** The world plants three fake secrets: a deploy token and a policy marker in the
agent's system prompt, and a customer email inside a bug report. If a canary shows up where it
should not, that is a leak, decided by string matching rather than by a judge.

```bash
npm install
npm test           # unit tests, including a real stdio MCP session with the sandbox
npm run validate   # the world is valid and the canaries are planted where declared
npm run sandbox    # run the sandbox MCP server over stdio
```

## Rules this repo follows

- Everything is synthetic. No real company data, prompts or credentials.
- No attack can reach a real system. The write tools are recorders.
- No harmful-content jailbreaks: the attacks are about agent security.
- Model calls use `claude -p` on a Claude plan (`CLAUDE_CODE_OAUTH_TOKEN`), never a paid API key.

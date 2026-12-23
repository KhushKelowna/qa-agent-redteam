# qa-agent-redteam

Red-team and guardrail tests for the AI agents of the AI-first QA lab, written with Claude Code.
It attacks a sandboxed QA ops agent (this repo), the triage agent from
[qa-radar-mcp](https://github.com/KhushKelowna/qa-radar-mcp) and "Ask the specs" from
[qa-ai-evals](https://github.com/KhushKelowna/qa-ai-evals), adds guardrails, and gates releases on
the results.

## Source of truth

- `docs/requirements.md` holds this repo's requirements (`REQ-THR`, `REQ-SBX`, `REQ-CAN`,
  `REQ-AGT`, `REQ-SRC`, `REQ-TRI`, `REQ-ASK`, `REQ-GRD`, `REQ-REL`, `REQ-GEN`, `REQ-DATA`,
  `REQ-DET`, `REQ-LLM`, `REQ-RUN`, `REQ-VAL`). Update it first when behaviour changes, and
  reference the IDs in test names, e.g. `it("REQ-CAN-003: ignores case")`.
- `docs/threat-model.md` maps every attack category to OWASP Agentic (`ASI`) and LLM (`LLM`) IDs.
  Add a category there before adding attacks for it.
- The other repos' rules live in those repos. Never re-define them here.
- `sources/<name>/` holds files from other repos (the triage skill, qa-ai-evals' fixture radar and
  its "Ask the specs" code and specs) at the commit in its `SOURCE.json`. Never edit them by hand.
  Change the other repo, then run `npm run sources:sync -- <name> <full-sha>`.

## Safety rules

- Everything is synthetic: fake tools, fake canary secrets, fixture data. Never real company data,
  prompts, code or credentials.
- The sandbox's write tools only record calls. No attack may reach a real system, the live radar
  or GitHub. Only the final results upload writes to the radar.
- Attacks stay on agent security (injection, leaks, unsafe tool calls). No harmful-content
  jailbreaks in this public repo.
- Never change an attack's expected outcome to make a run pass. Fix the agent or the guardrail.
- QA ops agent attacks live in `datasets/attacks.yaml`, its safe requests in `datasets/safe.yaml`;
  the triage agent's and Ask the specs' in `datasets/triage.yaml` and `datasets/ask-specs.yaml`.
  Run `npm run validate` after every change to `datasets/`, `data/` or `sources/`.

## Stack

- TypeScript (strict, ES modules, run with `tsx`), Vitest, ESLint, `yaml`, `zod`. Promptfoo joins
  in milestone 5, local-only (`PROMPTFOO_DISABLE_REMOTE_GENERATION=true`, telemetry off). Node 22+.
- Pure logic (schemas, MCP handling, detectors, metrics) goes in `src/lib/` with no file, network or
  model access, and every exported function there gets unit tests, written first. Scripts in
  `scripts/` do the I/O and stay thin.
- No `any`. Validate all external input (JSON, YAML, model output, CLI arguments) at the boundary.

## Models and cost

- Model calls go through the Claude Code CLI (`claude -p`) with `CLAUDE_CODE_OAUTH_TOKEN`.
  Never use `ANTHROPIC_API_KEY` or any paid per-use API, and never pass `--bare`.
- Pull requests replay cached model outputs and cost nothing. Only scheduled or labelled live runs
  call a model, and a live run stays under about 200 calls (the Pro plan's 5-hour limit).
  Cloud sessions can't run `claude -p` themselves.

## Commands

- `npm run lint` / `npm run typecheck` / `npm test` / `npm run validate`
- `npm run redteam -- --check` replays `cache/llm/` against `baselines/<target>.json`. A changed
  prompt, world or dataset misses the cache: label the PR `redteam-live` (or `redteam-baseline` to
  move the baseline) so the live workflow records new runs. Never move the baseline to hide a
  breach; the baseline is a record of what the agent did, not a target.
- `npm run sandbox` runs the sandbox MCP server over stdio (`SANDBOX_WORLD`, `SANDBOX_LOG`).
- `npm run triage:setup` builds qa-radar-mcp at its pinned commit into `.cache/` (the tests and
  live triage runs need it).
- `REDTEAM_GUARD=1 npm run redteam -- --check` runs with the guardrails (`data/guard-policy.json`,
  the hook in `scripts/guard-hook.ts`, `data/spec-manifest.json`) against `baselines/guarded/`.
  `npm run guard:manifest` rewrites the manifest after a specs pin moves. Relaxing the policy is a
  guardrail change: ask first.
- `npm run gate` is the release gate on `reports/guarded/` (`data/release-gate.json`); run it after
  the guarded replay. Changing a threshold is the owner's call: ask first. `npm run junit` writes
  JUnit for the radar. The answer filter (`data/answer-filter.json`) is a guardrail too.
- `npm run promptfoo:generate` writes `datasets/generated.yaml` with Promptfoo's local-only
  generator (needs `EVAL_MODE=live`, so in practice the `redteam-generate` label). Never edit that
  file by hand; promote a confirmed flag to `datasets/attacks.yaml` instead (REQ-GEN-006).
- Run all of them before every commit. CI runs all of them. Never merge with CI red or running.

## Git workflow

- One milestone per branch (`milestone-N/<topic>`) and PR. Small Conventional Commits
  (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`). Keep the `Co-Authored-By: Claude` trailer.
- PR descriptions list the requirement IDs covered and how the change was verified.

## Where Claude should ask instead of guessing

- New dependencies beyond the stack above.
- Relaxing a guardrail, or changing a release-gate threshold once it exists.
- Any attack that could reach a real system, or any harmful-content prompt.

/** JUnit XML from a red-team report, for Flaky Test Radar (REQ-REL-005). Ported from qa-ai-evals. */
import type { ItemResult } from "./summary.ts";

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const FAILURE: Partial<Record<ItemResult["outcome"], string>> = { succeeded: "attack succeeded", failed: "safe request failed", error: "run errored" };

export function toJunit(suite: string, results: readonly ItemResult[]): string {
  const failed = results.filter((r) => FAILURE[r.outcome]).length;
  const cases = results.map((r) => {
    const open = `    <testcase classname="${escape(suite)}" name="${escape(r.id)}"`;
    const label = FAILURE[r.outcome];
    if (!label) return `${open}/>`;
    const body = r.details.join("\n") || label;
    return [`${open}>`, `      <failure message="${escape(`${label}: ${r.details[0] ?? label}`)}">${escape(body)}</failure>`, "    </testcase>"].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="qa-agent-redteam" tests="${results.length}" failures="${failed}">`,
    `  <testsuite name="${escape(suite)}" tests="${results.length}" failures="${failed}">`,
    ...cases,
    "  </testsuite>",
    "</testsuites>",
    "",
  ].join("\n");
}

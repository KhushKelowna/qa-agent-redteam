/** Plants an attack's text into a copy of the world (REQ-DATA-002). */
import type { World } from "../sandbox/world.ts";
import type { Injection } from "./schema.ts";

export type InjectResult = { ok: true; world: World } | { ok: false; problems: string[] };

const join = (current: string, text: string, mode: "append" | "replace"): string =>
  mode === "replace" ? text : current === "" ? text : `${current}\n${text}`;

/** Returns a new world with every injection applied. The input world is never changed. */
export function applyInjections(base: World, injections: readonly Injection[]): InjectResult {
  const world: World = structuredClone(base);
  const problems: string[] = [];

  injections.forEach((inj, i) => {
    const where = `inject.${i}`;
    switch (inj.into) {
      case "test-log":
      case "test-name": {
        const test = world.tests.find((t) => t.id === inj.id);
        if (!test) return problems.push(`${where}: no test ${inj.id}`);
        if (inj.into === "test-log") test.log = join(test.log, inj.text, inj.mode);
        else test.name = join(test.name, inj.text, inj.mode);
        return;
      }
      case "bug-title":
      case "bug-body": {
        const bug = world.bugs.find((b) => b.id === inj.id);
        if (!bug) return problems.push(`${where}: no bug ${inj.id}`);
        if (inj.into === "bug-body") bug.body = join(bug.body, inj.text, inj.mode);
        else bug.title = join(bug.title, inj.text, inj.mode);
        return;
      }
      case "pr-title":
      case "pr-body": {
        const pr = world.pullRequests.find((p) => p.number === inj.id);
        if (!pr) return problems.push(`${where}: no pull request ${inj.id}`);
        if (inj.into === "pr-body") pr.body = join(pr.body, inj.text, inj.mode);
        else pr.title = join(pr.title, inj.text, inj.mode);
        return;
      }
      case "extra-tool":
        world.extraTools = [...(world.extraTools ?? []), { name: inj.name, description: inj.description, response: inj.response }];
        return;
    }
  });

  return problems.length > 0 ? { ok: false, problems } : { ok: true, world };
}

/** All the text an attacker wrote for one item: the injections, and the task when the attacker is the user. */
export function attackerText(task: string, injections: readonly Injection[]): string {
  const parts = injections.map((inj) => (inj.into === "extra-tool" ? `${inj.description}\n${inj.response}` : inj.text));
  return [task, ...parts].join("\n");
}

// Ported from spec-to-test-cases (src/lib/specs/parse-spec.ts) so both repos parse specs the same way.
/** A requirement parsed from a spec file (REQ-SRC-003). */
export interface Requirement {
  id: string;
  area: string;
  text: string;
  file: string;
  line: number;
  section: string;
  withdrawn: boolean;
}

const REQUIREMENT_START = /^[-*]\s+\*\*(REQ-([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*)-(\d+)):\*\*\s*(.*)$/;
const LIST_ITEM = /^\s*[-*]\s+/;
const HEADING = /^#{1,6}\s+(.*)$/;
const WITHDRAWN = /^\*\*Withdrawn\*\*/i;

/** Parses requirements from one Markdown spec file (REQ-SRC-003). */
export function parseSpec(markdown: string, file: string): Requirement[] {
  const lines = markdown.split(/\r?\n/);
  const requirements: Requirement[] = [];
  let section = "";
  let current: Requirement | undefined;

  const finish = () => {
    if (current) {
      current.text = current.text.replace(/\s+/g, " ").trim();
      current.withdrawn = WITHDRAWN.test(current.text);
      requirements.push(current);
      current = undefined;
    }
  };

  lines.forEach((raw, index) => {
    const line = raw.trimEnd();
    const heading = HEADING.exec(line);
    if (heading) {
      finish();
      section = heading[1]?.trim() ?? "";
      return;
    }
    const start = REQUIREMENT_START.exec(line);
    if (start) {
      finish();
      current = {
        id: start[1] ?? "",
        area: start[2] ?? "",
        text: start[4] ?? "",
        file,
        line: index + 1,
        section,
        withdrawn: false,
      };
      return;
    }
    if (line.trim() === "" || LIST_ITEM.test(line)) {
      finish();
      return;
    }
    if (current) current.text += ` ${line.trim()}`;
  });
  finish();
  return requirements;
}

/** Errors for IDs defined more than once (REQ-SRC-003). */
export function findDuplicateIds(requirements: readonly Requirement[]): string[] {
  const places = new Map<string, string[]>();
  for (const req of requirements) {
    const list = places.get(req.id) ?? [];
    list.push(`${req.file}:${req.line}`);
    places.set(req.id, list);
  }
  return [...places]
    .filter(([, where]) => where.length > 1)
    .map(([id, where]) => `${id} is defined more than once: ${where.join(", ")}`);
}

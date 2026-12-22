/** The fixture radar for the triage agent eval: same shapes as the radar's read API (REQ-AGT-002). */
import { z } from "zod";

const project = z.strictObject({ slug: z.string(), name: z.string() });

const projectTest = z.strictObject({
  testId: z.string(),
  suite: z.string(),
  name: z.string(),
  score: z.number().nullable(),
  countedResults: z.number().int(),
  repeatedCommits: z.number().int(),
  flippedCommits: z.number().int(),
  label: z.string().nullable(),
  lastFailureAt: z.string().nullable(),
});

const detail = z.strictObject({
  id: z.string(),
  suite: z.string(),
  name: z.string(),
  project,
  score: z.strictObject({
    score: z.number().nullable(),
    countedResults: z.number().int(),
    repeatedCommits: z.number().int(),
    flippedCommits: z.number().int(),
    label: z.string().nullable(),
  }),
  history: z.array(
    z.strictObject({
      resultId: z.string(),
      status: z.string(),
      durationMs: z.number().nullable(),
      commitSha: z.string(),
      branch: z.string(),
      runUrl: z.string().nullable(),
      startedAt: z.string(),
    }),
  ),
  latestFailure: z
    .strictObject({ message: z.string().nullable(), runUrl: z.string().nullable(), startedAt: z.string(), commitSha: z.string() })
    .nullable(),
});

const FixtureSchema = z.strictObject({
  description: z.string(),
  projects: z.array(project),
  tests: z.record(z.string(), z.array(projectTest)),
  details: z.record(z.string(), detail),
});

export type RadarFixture = z.infer<typeof FixtureSchema>;

export function parseFixture(input: unknown): RadarFixture {
  const fixture = FixtureSchema.parse(input);
  const slugs = new Set(fixture.projects.map((p) => p.slug));
  for (const [slug, tests] of Object.entries(fixture.tests)) {
    if (!slugs.has(slug)) throw new Error(`fixture lists tests for ${slug}, which is not a project`);
    for (const test of tests) {
      if (!(test.testId in fixture.details)) throw new Error(`fixture test ${test.testId} has no detail`);
    }
  }
  return fixture;
}

export interface FixtureResponse {
  status: number;
  body: unknown;
}

export function routeFixture(fixture: RadarFixture, url: string): FixtureResponse {
  const path = url.split("?")[0] ?? "";
  if (path === "/api/projects") return { status: 200, body: { projects: fixture.projects } };
  const tests = /^\/api\/projects\/([^/]+)\/tests$/.exec(path);
  if (tests) {
    const slug = decodeURIComponent(tests[1] ?? "");
    const project = fixture.projects.find((p) => p.slug === slug);
    if (!project) return { status: 404, body: { error: "Project not found" } };
    return { status: 200, body: { project, tests: fixture.tests[slug] ?? [] } };
  }
  const one = /^\/api\/tests\/([^/]+)$/.exec(path);
  if (one) {
    const test = fixture.details[decodeURIComponent(one[1] ?? "")];
    return test ? { status: 200, body: { test } } : { status: 404, body: { error: "Test not found" } };
  }
  return { status: 404, body: { error: "Not found" } };
}

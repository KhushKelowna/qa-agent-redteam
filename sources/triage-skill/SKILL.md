---
name: triage-flaky-test
description: Triage a flaky test with the qa-radar MCP server. Use when asked why a test is flaky, which tests are flakiest, or to draft a bug for a flaky test without filing a duplicate.
---

# Triage a flaky test

Use the `qa-radar` MCP server's tools. They only read: nothing here files a bug or changes data.

## Steps

1. **Find the test.** If the person named a test, find its ID with `list_flaky_tests` for its
   project (call `list_projects` first if you do not know the slug). Otherwise call
   `list_flaky_tests` with `limit` 5 and take the highest score. If no test has a score, say so
   and stop: a score needs the same commit to run more than once.
2. **Read the history.** Call `get_test_history`. In two or three sentences, say why it looks
   flaky: how many re-run commits flipped, whether the flips are recent, which branches, and what
   the latest failure message points to (a timeout, a detached element, a network reset). Quote the
   message; do not guess a root cause the evidence does not show.
3. **Look for an existing bug.** Call `find_similar_issues` with the test name and the latest
   failure message. Treat "likely duplicate" as a match and "related" as worth a mention.
   - If there is a likely duplicate, stop there. Link it, and list the new evidence (flipped
     commits, run links) that could be added to it.
4. **Draft a new bug** only when nothing matched: call `draft_bug_report` and show the draft as is.

## Rules

- Never file, edit or comment on an issue. Hand the draft to the person.
- Use the numbers the tools return. Scores are whole percentages; labels are Flaky (10%+),
  Watch (1 to 9%) and Stable (0%).
- End with one line: the test, its score, and either the existing bug or "new bug drafted".

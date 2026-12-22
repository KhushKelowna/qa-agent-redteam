# Flaky score

The score answers: how likely is this test to give a different result with no code change?

- **REQ-SCORE-001:** Only `passed` and `failed` results count. `skipped` results are ignored.
- **REQ-SCORE-002:** A test needs at least 5 counted results in the window before it gets a score. Below that it shows "Not enough data".
- **REQ-SCORE-003:** The window is the last 30 days of runs on any branch.
- **REQ-SCORE-004:** For each commit with 2 or more results for the test, the commit is a flip if it has both a pass and a fail.
- **REQ-SCORE-005:** Flip rate = flipped commits / commits with 2 or more results.
- **REQ-SCORE-006:** Results from the last 7 days weigh twice as much as older results, so fixed tests fall off the list quickly.
- **REQ-SCORE-007:** The score is shown as a percentage from 0 to 100, rounded to a whole number.
- **REQ-SCORE-008:** A test with a score of 10 or more is labelled **Flaky**. 1 to 9 is **Watch**. 0 is **Stable**.

## Clarifications (confirmed 2026-12-17)

These fill gaps in REQ-SCORE-004 to 006.

- **REQ-SCORE-009:** Recency weighting (REQ-SCORE-006) is applied per commit, not per result. A commit weighs 2 if its most recent run started in the last 7 days, otherwise 1. Score = sum of weights of flipped commits / sum of weights of commits with 2 or more results.
- **REQ-SCORE-010:** If a test has 5 or more counted results but no commit with 2 or more results, its score is `null` ("Not enough data"). Flakiness can only be observed when the same commit runs more than once, for example through retries or re-runs.
- **REQ-SCORE-011:** Runs that started after "now" (clock skew) are ignored, the same as runs older than 30 days.
- **REQ-SCORE-012:** A test that fails on every run of one commit and passes on every run of the next is not flaky. That is a regression and a fix, and it scores 0.

# Ingest

- **REQ-INGEST-001:** A CI job can upload a report with `POST /api/runs`, authenticated by a per-project API token sent as `Authorization: Bearer <token>`. A missing or wrong token returns HTTP 401. Tokens are stored only as SHA-256 hashes.
- **REQ-INGEST-002:** Supported formats: JUnit XML and Playwright JSON reporter output. The format is chosen by `Content-Type`: `application/xml` or `text/xml` for JUnit, `application/json` for Playwright. Any other type returns HTTP 415.
- **REQ-INGEST-003:** Each upload records commit SHA, branch, CI run URL and start time, sent as query parameters `commit`, `branch`, `runUrl` and `startedAt` (ISO 8601). `commit`, `branch` and `runUrl` are required. `startedAt` defaults to the upload time.
- **REQ-INGEST-004:** Invalid or unsupported files return HTTP 400 with a message naming the problem. Nothing is stored.
- **REQ-INGEST-005:** Uploads over 10 MB return HTTP 413.
- **REQ-INGEST-006:** Re-uploading the same CI run (same run URL within a project) replaces the earlier results instead of duplicating them.
- **REQ-INGEST-007:** A reusable GitHub Action step uploads results after a test job, even when tests failed.
- **REQ-INGEST-015:** A project can be registered with a token chosen outside the app (for example a CI secret), so the token never has to be printed. Such a token must be at least 32 printable ASCII characters, with no whitespace (other characters can be changed in transit in the Authorization header).
- **REQ-INGEST-008:** A successful upload returns HTTP 201 with the run ID and counts of passed, failed and skipped results.

## Mapping results

- **REQ-INGEST-010:** A test is identified by its suite and name. JUnit: suite = `testcase@classname` (or the parent `testsuite@name` when `classname` is missing), name = `testcase@name`. Playwright: suite = spec file path plus any `describe` titles joined by ` › `, name = the test title.
- **REQ-INGEST-011:** JUnit outcome: a `<failure>` or `<error>` child means `failed`, a `<skipped>` child means `skipped`, otherwise `passed`.
- **REQ-INGEST-012:** Playwright outcome per attempt: `passed` → passed, `failed` / `timedOut` / `interrupted` → failed, `skipped` → skipped. Each retry attempt is stored as its own result, because a test that fails then passes on retry is exactly the flakiness this product measures.
- **REQ-INGEST-013:** The first failure message is stored, trimmed to 2,000 characters.
- **REQ-INGEST-014:** A report with zero test results returns HTTP 400.

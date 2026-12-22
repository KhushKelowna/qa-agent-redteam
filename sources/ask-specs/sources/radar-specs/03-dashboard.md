# Dashboard

- **REQ-DASH-001:** The home page shows suite pass rate per day for the last 30 days as a line chart.
- **REQ-DASH-008:** When fewer than two days have results, the chart says so (a line needs two days) and labels the single day's value, so it never looks empty.
- **REQ-DASH-002:** The home page lists the 10 tests with the highest flaky score, with score, label and last failure date.
- **REQ-DASH-009:** Tests without a score ("Not enough data") are left out of the top list, because they have no flaky score to rank by. If no test has a score yet, the list area says so and explains what a score needs.
- **REQ-DASH-003:** Clicking a test opens its detail page with a strip of its last 50 results, newest on the right, coloured by outcome.
- **REQ-DASH-004:** The test detail page shows the latest failure message and links to the CI run.
- **REQ-DASH-005:** Users can filter by project and branch. Filters are kept in the URL so links can be shared.
- **REQ-DASH-006:** Empty states explain what to do next, for example how to upload the first report.
- **REQ-DASH-007:** Pages meet WCAG 2.2 AA colour contrast. Outcome colours are never the only signal; each has a text label or icon.

# Overview

## Problem

Flaky tests pass and fail without any code change. They waste CI time, hide real bugs and erode
trust in automation. Most CI tools show one run at a time, so flakiness is hard to see.

## Product

Flaky Test Radar collects test results from every CI run, scores each test for flakiness, and
shows the worst offenders on a dashboard and a mobile app.

## Users

- **QA engineer:** finds and fixes the flakiest tests first.
- **QA lead:** tracks suite health over time and reports it to the team.
- **Developer:** checks whether a failing test is known to be flaky before investigating.

## Glossary

- **Run:** one execution of a test suite in CI, tied to a commit SHA and branch.
- **Result:** the outcome of one test in one run: `passed`, `failed` or `skipped`.
- **Flip:** a test that has both `passed` and `failed` results on the same commit.

## General requirements

- **REQ-GEN-001:** The app is usable without an account in read-only demo mode, using synthetic data.
- **REQ-GEN-002:** All demo data is synthetic. No real company test names or data are stored.
- **REQ-GEN-003:** Every interactive element has a stable `data-testid` attribute.

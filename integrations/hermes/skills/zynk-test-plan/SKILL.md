---
name: zynk-test-plan
description: "Derive what to test from a finished diff: risk per change, test type per risk, minimal set, one gate run."
version: 1.0.1
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Testing, QA, Test Plan, Verification]
    related_skills: [zynk-dev-method]
---

# Test plan from the finished diff

Run after implementation is complete (phase 4 of `zynk-dev-method`), never per step.

## 1. Inventory the change

`git diff --stat` and `git status` against the base branch. For each changed unit write one line: file or symbol, what behavior changed, who depends on it.

## 2. Pick the level per change

| Change                                                   | Test level                                  | Why                                                                          |
| -------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| Pure logic (parsers, reducers, math, mapping)            | Unit                                        | Fast, exhaustive over edge cases                                             |
| UI component or terminal frame                           | Component/snapshot (test renderer)          | Proves layout and key handling                                               |
| Boundary with another system (RPC, HTTP, DB, queue, CLI) | Contract, then integration                  | Contract catches renamed methods or fields; integration proves the real path |
| User flow across several parts                           | End-to-end or a scripted live run           | Only when the flow itself changed                                            |
| Config, docs, copy                                       | None, or a load/parse check                 | Avoid ceremony                                                               |
| Bug fix                                                  | A regression test that fails before the fix | Proves the fix and pins it                                                   |

For each item list: happy path, the failure paths the code handles, and boundaries (empty, max, invalid). Skip what an existing test already covers; name that test.

## 3. Write, then run once

Write all missing tests first. Then run the gate a single time and collect every failure. Classify each: the test is wrong (outdated spec) or the code is wrong (real bug). Fix in batch, rerun the failed ones, then the full gate once.

## 4. Evidence

Keep the gate output (the Zynk QA Center stores it outside the repository, under `~/.local/state/zynk/evidence/<repo>-<hash>/<run>/`). The final report cites pass/fail counts from that run. A claim without a run is not a result.

## Heavy suites

If the repo says heavy suites run only in CI (or the machine is weak), run the targeted tests for touched projects locally and leave the full suite to CI, saying so in the report.

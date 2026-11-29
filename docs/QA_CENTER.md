# QA Center (specification)

Status: **not implemented.**

## Model
A QA pipeline is a workflow (WORKFLOW_ENGINE.md) whose tasks are verification stages with machine-readable results:

| Stage | Adapter | Result source |
|---|---|---|
| Static analysis / lint | project command | exit code + parsed output (ESLint JSON, etc.) |
| Type check | `tsc --noEmit` or equivalent | exit code + diagnostics |
| Unit / integration tests | Bun, Vitest, Jest, pytest | JUnit XML or JSON reporters |
| Build | project command | exit code |
| E2E / browser | Playwright | JSON reporter, traces, screenshots |
| Visual regression | Playwright snapshots | diff images |
| Security / deps | `bun audit`, `npm audit --json`, etc. | JSON |

Commands come from project config (`.zynk/qa.yaml`) or are proposed by the agent and confirmed by the user.

## Evidence
Every gate stores artifacts under `.zynk/evidence/<run-id>/` (logs, reports, screenshots, traces). The UI shows only what exists on disk. "Visually validated" requires a screenshot or snapshot diff produced in that run.

## Correction loop
Detect → collect evidence → reproduce (rerun failing test alone) → agent proposes fix → user approves per Hermes policy → rerun affected tests → regression run → report. Bounded by `maxIterations`, `maxTokens` and `maxMinutes`; stops on the first limit.

## Acceptance criteria
- A run with any failed mandatory gate cannot be reported as passed.
- Each finding links to its evidence file and a reproduction command.
- Loops terminate on limits with a clear report of the last state.

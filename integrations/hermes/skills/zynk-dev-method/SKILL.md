---
name: zynk-dev-method
description: "Methodical development loop: understand, plan, implement without per-step tests, then plan and run tests once at the end."
version: 1.0.0
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Process, Planning, Development, Testing, Method]
    related_skills: [zynk-test-plan, zynk-orchestration, zynk-memory, zynk-economy]
---

# Methodical development loop

Use for any change that touches code: feature, fix, refactor. One-line answers and pure research do not need it.

The goal is a flow where nothing gets lost and no time goes to re-running checks after every edit. Tests run once, at the end, on a plan made from the finished diff.

## Phases and exit criteria

1. **Understand.** Read the request, then recall before reading code (`zynk-memory`: memory, past sessions, project notes). Read only the files the change needs. Exit: you can state the problem, the files involved and the acceptance criteria in three lines. If a real decision is the user's (scope, product behavior, destructive action), ask once, with a recommended option; otherwise decide and note the decision.
2. **Plan.** Write the plan with the `todo` tool: one item per deliverable, in execution order, each small enough to finish in one go. The todo list is the single source of truth for what is left; Zynk shows it live. Exit: every acceptance criterion maps to at least one item.
3. **Implement.** Work item by item and mark each done as you finish it. Do **not** run tests, typecheck, lint or builds after each step. The only allowed check mid-way is one that unblocks you (an import path, an API signature, a command's flags). Anything you notice that is out of scope goes into the todo list as a deferred item, never silently fixed and never forgotten.
4. **Test plan.** When every implementation item is done, load `zynk-test-plan` and derive from the final diff what must be tested, at which level, and what already covers it. Write the missing tests.
5. **Gate, once.** Run the project's gate a single time (Zynk QA Center `/qa`, or the gate named in the repo's AGENTS.md/CLAUDE.md). Collect every failure first, fix them as a batch, then rerun only what failed, then the full gate once more. Never weaken, skip or delete an assertion to get green.
6. **Report.** What changed (files), what was verified and how (gate output), what is deferred (the remaining todo items), and decisions made on the user's behalf. Durable decisions go to memory (`zynk-memory`).

## Rules that keep work from getting lost

- One open todo list per task; never keep a second list in prose.
- Every deferred finding is a todo item with enough context to act on later.
- Before ending a turn with unfinished items, say which ones and why.
- The repo's own rules (AGENTS.md, CLAUDE.md, CONTRIBUTING.md) win over this skill: if a repo demands a check at a specific moment, do it then.
- Report only state the runtime or a command produced; never claim "tests pass" without the run.

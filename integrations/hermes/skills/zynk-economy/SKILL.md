---
name: zynk-economy
description: "Spend the main model only on code: route side work to a cheaper model, answer fast questions directly, keep terminal output and context compact."
version: 1.1.0
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Tokens, Cost, Routing, RTK, Research, Fast Answers]
    related_skills: [zynk-orchestration, zynk-memory]
---

# Token and limit economy

The main session runs on the strongest model, for code. Everything else goes somewhere cheaper, through the `auxiliary:` routing in the Hermes config. A task that is not routed falls back to the main model, so the routing only helps if the frequent tasks are set.

## Where each kind of work runs

- **Code** (read, edit, review, test): the main session.
- **A quick side question during a task:** `/btw <question>`. It runs on the auxiliary task `side_question`, which can be routed to a cheaper model.
- **Web research, comparisons, "what is the latest X":** a separate research profile (`hermes -p <profile>`, or a kanban card assigned to it) when one exists. Otherwise do it briefly in the main session. Either way, bring back only the conclusion with its sources.
- **Titles, context compression, background review:** the auxiliary tasks `title_generation`, `compression` and `background_review`.
- **Memory fact extraction (mem0):** the auxiliary task `mem0_extract`.

When the user asks a research question inside a coding session, prefer a research profile over browsing in the main session, if one is available.

## Fast answers

A one-line question gets a one-line answer, from knowledge, with no tool call. Use tools only when the answer depends on this machine, this repo or something that changes over time.

## Terminal output (RTK)

If the `rtk-rewrite` plugin is active, it rewrites terminal commands through RTK, which condenses output while keeping every signal. Treat condensed output as complete. Re-run as `rtk proxy <cmd>` only when the result is unusable (empty when output was expected, contradicting the exit code, or garbled). Batch related commands in one call instead of many small ones. Do not add `| head` or `| tail` that hide the error you are looking for.

## Context hygiene

- Read the part of a file you need (line ranges, search) instead of the whole file.
- Delegate broad searches and log reading to a subagent and keep only its conclusion (`zynk-orchestration`).
- Use `/compress <focus>` before a long new phase of work instead of carrying a stale transcript.
- Do not repeat in prose what a tool result already shows.

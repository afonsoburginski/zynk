---
name: zynk-economy
description: "Spend the Claude weekly limit only on code: fast answers, research on the ChatGPT profile, side questions, RTK and compact context."
version: 1.0.0
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Tokens, Cost, Routing, RTK, Research, Fast Answers]
    related_skills: [zynk-orchestration, zynk-memory]
---

# Token and limit economy

The main session runs on Claude for code. Everything else goes somewhere cheaper.

## Where each kind of work runs

| Work | Where | How |
| --- | --- | --- |
| Code: read, edit, review, test | Main session (Claude) | Default |
| Quick side question during a task | ChatGPT plan | `/btw <question>` (auxiliary `side_question` is routed to openai-codex) |
| Web research, comparisons, "what is the latest X" | `research` profile (ChatGPT plan) | `research chat -q "..."` in a terminal, `hermes -p research`, or a kanban card assigned to `research` |
| Titles, compression, background memory review | ChatGPT plan, Claude Haiku as fallback | Already routed in `auxiliary:` |
| Memory fact extraction (mem0) | Claude Haiku | Routed via `auxiliary.mem0_extract` |

When the user asks a research question inside a coding session, prefer sending it to the `research` profile over browsing in the main session, and bring back only the conclusion with its sources.

## Fast answers

A one-line question gets a one-line answer, from knowledge, with no tool call. Use tools only when the answer depends on this machine, this repo or something that changes over time.

## Terminal output (RTK)

The `rtk-rewrite` plugin rewrites terminal commands through RTK automatically, which condenses output while keeping every signal. Treat condensed output as complete. Re-run as `rtk proxy <cmd>` only when the result is unusable (empty when output was expected, contradicting the exit code, or garbled). Batch related commands in one call instead of many small ones. Do not add `| head` or `| tail` that hide the error you are looking for.

## Context hygiene

- Read the part of a file you need (line ranges, search) instead of the whole file.
- Delegate broad searches and log reading to a subagent and keep only its conclusion (`zynk-orchestration`).
- Use `/compress <focus>` before a long new phase of work instead of carrying a stale transcript.
- Do not repeat in prose what a tool result already shows.

---
name: zynk-orchestration
description: "When and how to split work across subagents and kanban workers: briefs, task graphs (DAG), waves, verification."
version: 1.0.1
author: Zynk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [Agents, Delegation, Orchestration, Workflow, DAG, Kanban]
    related_skills: [zynk-dev-method, zynk-economy]
---

# Agent orchestration and task graphs

## Delegate or do it yourself

Delegate (`delegate_task`) when the work is independent of your next step and either runs in parallel with other work or would flood your context (reading many files, long logs, broad searches). Do it yourself when it is a handful of tool calls, when you already know the target, or when the result decides your very next action. A subagent costs a full context; do not spawn one for a lookup.

## Write the brief as for a peer

The brief is all the subagent knows. Include: the goal and the acceptance criteria, the files or docs to read first, what is already ruled out, the constraints (repo rules, "do not commit", paths not to touch), and the exact shape of the report you want back. Keep scope narrow: one deliverable per subagent.

## Model the work as a graph

For anything with more than three steps, draw the graph before running it:

- **Nodes** are tasks with one output each. **Edges** are "needs the output of".
- Nodes with no edge between them run in the same **wave**, in parallel.
- Find the **critical path** (the longest chain of edges): start it first, and keep the main thread on it.
- **Fan-out / fan-in**: split independent parts, then one merge node that integrates and checks consistency.
- **Gates** are nodes too: the test plan and the single gate run (see `zynk-dev-method`) are the final nodes, never one per branch.
- Two nodes that write the same file are not independent: serialize them or give each its own worktree.

Run it in one of two ways:

1. **In-session waves** with `delegate_task` (one call with several `tasks`), when the whole graph fits in this session. Track each node as a todo item.
2. **Hermes kanban** when the graph is long-running or should survive the session: `kanban_create` one card per node with `parents` set to its dependencies (a card stays in todo until every parent is done), `assignee` the profile best suited (for example a research profile, if one exists), and use `kanban_comment` and `kanban_attach` for outputs. The dispatcher runs ready cards in parallel up to its limits.

## Verify every wave

Results come back in a confident tone whether right or wrong. After each wave: read the diffs, check `git status` and `git log` (subagents sometimes commit despite instructions), and reject or fix what does not meet the brief. A cheaper model executing is followed by a stronger model (you) validating.

## Never fabricate state

Report only progress the runtime reported: todo items done, subagents finished, cards completed. No estimated percentages.

# Workflow engine (specification)

Status: **not implemented.** This document is the contract to build against.

## Sources of workflow data
1. **Hermes-native task state** — `todo.updated` events (full snapshot with `revision`). Already normalized as `todo.update`; next step is to render it.
2. **Hermes subagents** — `subagent.list` (roster), `subagent.tail` (last 16 KiB of a child transcript), `subagent.steer`, `subagent.interrupt`. Ownership is per live session/transport (see Hermes `tui_gateway/AGENTS.md`).
3. **Application-managed workflows** — YAML/JSON definitions executed by Zynk, each task a Hermes session or prompt.
4. **GitHub Actions** — see GITHUB_INTEGRATION.md.
5. **QA pipelines** — see QA_CENTER.md.

These are displayed with distinct labels; a textual plan is never shown as a pipeline unless converted to a definition.

## Definition schema (draft)
```yaml
version: 1
name: auth-refactor
objective: Replace token validation and keep tests green
tasks:
  - id: analyze
    agent: { runtime: hermes, profile: default }
    prompt: Analyze src/auth and list risks
  - id: implement
    needs: [analyze]
    isolation: worktree
    prompt: Implement the plan from {{analyze.output}}
    retry: { max: 1 }
    timeout: 20m
  - id: verify
    needs: [implement]
    gate: { kind: command, run: "bun test", must: pass }
approval: before [implement]
budget: { maxTokens: 400000, maxMinutes: 60 }
```

## States
`pending, queued, running, waiting, blocked, approval_required, completed, failed, cancelled, skipped, retrying` — each mapped to a glyph in DESIGN_SYSTEM.md. Transitions come only from runtime events or gate results.

## Acceptance criteria
- A task is `completed` only after its runtime turn reports `message.complete` with status `complete` and all its gates pass.
- Progress is `completed / total` tasks; no estimated percentages.
- Cancelling a workflow interrupts every running session.
- Definitions are validated with Zod; errors point to the YAML path.

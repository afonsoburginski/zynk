# Roadmap

Status legend: ✓ done and verified · ◐ partial · ○ not started.

## Phase 0 — Research and discovery ✓

- ✓ Cursor CLI, Qoder CLI, xAI (Grok) Build audits in [research/](research/) (x.ai/build itself returned 403; findings rely on secondary sources and are labelled).
- ✓ Feature parity matrix.
- ✓ Hermes gateway inspected; proof of concept streamed a real turn.
- ✓ OpenTUI 0.9 validated (Markdown streaming, sticky scroll, textarea bindings, test renderer).

## Phase 1 — Core foundation ✓

- ✓ Bun + strict TypeScript + OpenTUI React shell.
- ✓ Tokens, three themes, primitives.
- ✓ Validated config.
- ✓ Runtime contracts and Hermes adapter with real streaming.
- ○ Component playground.

## Phase 2 — Conversational experience ◐

- ✓ Transcript, Markdown, tool rows, inline diffs, composer, history, `/` and `@` suggestions, session picker, palette, approvals, status bar, headless.
- ✓ Optional sidebar (Ctrl+B, `/sidebar`): session metrics, git-aware file tree with `@path` insertion, gateway process tree, shortcuts to Workflow, Git and QA.
- ○ Transcript windowing, history search, export formats beyond Markdown, persistent drafts, editing queued prompts.
- ○ Native model picker (today `/model` passes through to Hermes).
- ○ Execution modes (Ask/Plan/Agent) enforced through Hermes toolsets/approval modes. Requires verifying which gateway methods change toolsets and approval mode per session.

## Phase 3 — Workflows and agents ○

Spec: [WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md). First step: surface Hermes `todo.updated` as a live task list and `subagent.list`/`subagent.tail` as an agent tree, since both are real runtime data.

## Phase 4 — Git and GitHub ○

Spec: [GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md).

## Phase 5 — Quality assurance ○

Spec: [QA_CENTER.md](QA_CENTER.md).

## Phase 6 — Customization ○

Keybindings, layouts, output styles, extension API, hot reload.

## Phase 7 — Hardening ○

PTY tests across terminals, Linux verification, reconnection with `session.events.since`, release packaging.

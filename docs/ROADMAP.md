# Roadmap

Status legend: ✓ done and verified, ◐ partial, ○ not started. The [changelog](../CHANGELOG.md) is the record of what shipped, release by release.

## Phase 0: research and discovery ✓

- ✓ Cursor CLI, Qoder CLI and xAI (Grok) Build audits in [research/](research/) (x.ai/build itself returned 403; findings rely on secondary sources and are labelled).
- ✓ Feature parity matrix.
- ✓ Hermes gateway inspected; proof of concept streamed a real turn.
- ✓ OpenTUI 0.9 validated (Markdown streaming, sticky scroll, textarea bindings, test renderer).

## Phase 1: core foundation ✓

- ✓ Bun, strict TypeScript and OpenTUI React shell.
- ✓ Tokens, nine themes, primitives.
- ✓ Validated config.
- ✓ Runtime contracts and the Hermes adapter with real streaming, over WebSocket (attached to the profile gateway) with a stdio fallback.
- ○ Component playground.

## Phase 2: conversational experience ◐

- ✓ Transcript, Markdown, tool rows, inline diffs, composer, history, `/` and `@` suggestions, session picker, command palette, approvals, status bar, headless mode.
- ✓ Native model picker, and the other Hermes client commands (`/reasoning`, `/fast`, `/compress`, `/undo`, `/plugins`, `/tools`, `/skills`, and more).
- ✓ Messages sent while a task runs steer it by default; `/queue` runs after it and `/now` redirects it.
- ✓ Optional sidebar (Ctrl+B, `/sidebar`): Activity (what runs), Changes (files changed against `HEAD`) and Session (context, tokens, plan), resizable and foldable.
- ○ Transcript windowing, history search, export formats beyond Markdown, persistent drafts, editing queued prompts.
- ○ Execution modes (Ask, Plan, Agent) enforced through Hermes toolsets and approval modes. This needs a check of which gateway methods change toolsets and approval mode per session.

## Phase 3: workflows and agents ◐

Spec: [WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md).

- ✓ Workflow view (Ctrl+W): the agent's plan from `todo.updated`, a timeline of turns and actions with a Gantt, and the live subagent tree.
- ✓ Subagent and spawn-tree graphs, an inspector for each action and agent, interrupt for a running subagent, and saved runs.
- ✓ Work that outlives the turn (background subagents, background processes) stays visible.
- ○ Application-managed workflow definitions (YAML or JSON executed by Zynk), the third source in the spec.

## Phase 4: Git and GitHub ◐

Spec: [GITHUB_INTEGRATION.md](GITHUB_INTEGRATION.md).

- ✓ Git and GitHub view (Ctrl+G): changes with readable diffs, stage, commit and push, pull requests with checks, Actions runs with jobs and logs, and "investigate with agent".
- ○ Pull request checkout, request review, log windowing above 5 MB, rate-limit reset display.

## Phase 5: quality assurance ◐

Spec: [QA_CENTER.md](QA_CENTER.md).

- ✓ QA Center (`/qa`): gate detection, sequential runs with live status, evidence on disk, and "fix with agent".
- ○ Browser and visual verification, coverage thresholds, parallel stages, correction-loop limits, parsed reporters (JUnit, ESLint JSON).

## Phase 6: customization ○

Configurable keybindings, layouts, output styles, extension API, hot reload.

## Phase 7: hardening and distribution ◐

- ✓ CI on Linux and macOS (format check, type check, unit and component tests; the contract tests skip themselves when Hermes is not installed).
- ✓ Reconnect to the gateway with backoff and `session.resume` of every held session.
- ✓ Distribution: the npm package `zynk`, the install script, `zynk setup` for the Zynk pack for Hermes (memory, code retrieval, process skills), `zynk update` and a once-a-day update notice.
- ○ PTY tests across terminals (tmux, iTerm2, Kitty, bracketed paste over a real PTY).
- ○ Event replay with `session.events.since`.
- ○ ACP adapter, the planned secondary runtime adapter.

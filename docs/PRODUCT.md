# Product

## Goal

A terminal environment that can replace the stock Hermes CLI for daily engineering work: a calm conversational surface, with live observability of what the agent is doing, and specialized views for workflows and subagents, Git and GitHub, and evidence-backed QA.

## Principles

- **Conversation first.** The transcript and composer own the screen. Everything else is an overlay, a panel that appears when needed, or a dedicated view.
- **Only real state.** Every status, number and progress indicator comes from a runtime or integration event. Plans are never displayed as executable pipelines; nothing is marked complete because time passed.
- **Keyboard first, progressive disclosure.** Tool output is collapsed by default; one key expands it.
- **Runtime-agnostic UI.** The UI adapts to discovered runtime capabilities; Hermes is the first adapter.

## What ships

- The terminal UI: conversation, sessions, command palette, approvals, the sidebar, the Workflow view, the Git and GitHub view and the QA Center.
- Headless mode (`zynk -p`) for scripts and CI, with text, JSON and JSONL output and documented exit codes.
- The Zynk pack for Hermes (`zynk setup`): long-term memory with mem0, optional code retrieval with memo, five process skills and a memory distill hook for setups without mem0. See [HERMES_INTEGRATION.md](HERMES_INTEGRATION.md).
- `zynk update` and a once-a-day notice when Zynk or Hermes has an update.

## Users

Engineers who already run Hermes, or want to start, and want a faster, more legible terminal UI, plus scripted and CI use through headless mode.

## Scope by phase

See [ROADMAP.md](ROADMAP.md). Reference products and the parity matrix: [research/](research/), [FEATURE_PARITY.md](FEATURE_PARITY.md).

## Non-goals

- Re-implementing Hermes intelligence, memory, tools or scheduling. The pack configures Hermes' own memory provider; Zynk has no memory engine of its own.
- Copying the branding or assets of reference products.
- Cloud agent hosting.

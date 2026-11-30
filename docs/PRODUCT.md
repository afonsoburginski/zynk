# Product

## Goal

A terminal environment that can replace the stock Hermes CLI for daily engineering work: a calm conversational surface, with observability of what the agent is doing and, over time, workflows, multiple agents, Git/GitHub and evidence-backed QA in specialized views.

## Principles

- **Conversation first.** The transcript and composer own the screen. Everything else is an overlay, a panel that appears when needed, or a dedicated view.
- **Only real state.** Every status, number and progress indicator comes from a runtime or integration event. Plans are never displayed as executable pipelines; nothing is marked complete because time passed.
- **Keyboard first, progressive disclosure.** Tool output is collapsed by default; one key expands it.
- **Runtime-agnostic UI.** The UI adapts to discovered runtime capabilities; Hermes is the first adapter.

## Users

Engineers who already run Hermes and want a faster, more legible terminal UI, plus scripted/CI use through headless mode.

## Scope by phase

See [ROADMAP.md](ROADMAP.md). Reference products and the parity matrix: [research/](research/), [FEATURE_PARITY.md](FEATURE_PARITY.md).

## Non-goals

- Re-implementing Hermes intelligence, memory, tools or scheduling.
- Copying the branding or assets of reference products.
- Cloud agent hosting.

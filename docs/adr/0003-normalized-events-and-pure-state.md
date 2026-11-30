# ADR 0003: Normalized runtime events and a pure conversation reducer

Date: 2026-11-29 · Status: Accepted

## Decision

Adapters translate wire events into `RuntimeEvent` (with session id, sequence, timestamp and origin). Conversation state is a pure reducer over these events. UI components never see raw frames. Events are batched every 33 ms before dispatch.

## Consequences

- A second runtime (ACP, Codex) only needs a new adapter.
- State logic is unit-testable without a terminal.
- `origin` distinguishes runtime facts from application events, preventing fabricated state.

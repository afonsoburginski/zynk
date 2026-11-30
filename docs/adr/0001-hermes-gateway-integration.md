# ADR 0001: Integrate with Hermes through tui_gateway JSON-RPC over stdio

Date: 2026-11-29 · Status: Accepted

## Context

Zynk must use Hermes as its runtime without forking or scraping the Hermes TUI. Hermes exposes `tui_gateway`, a JSON-RPC backend already shared by its TUI, desktop app and dashboard, with a Pydantic-declared contract generated to TypeScript and OpenRPC.

## Decision

Spawn `python -m tui_gateway.entry` with the interpreter from the Hermes launcher and speak newline-delimited JSON-RPC over stdio. Validate the consumed subset with permissive Zod schemas and verify names against the installed OpenRPC document in a contract test. Do not vendor the 200 KB generated TypeScript contract.

## Consequences

- Every Hermes capability (config, memory, skills, MCP, approvals, sessions) works unchanged.
- Zynk depends on the gateway's stability; additive changes are tolerated by loose schemas, and removals fail the contract test.
- WebSocket transport and replay remain available for a later reconnection feature.

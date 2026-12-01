# Architecture

```
┌──────────────── Zynk (Bun) ────────────────┐        ┌──── Hermes (Python) ────┐
│ tui/        screens, components, overlays     │        │                          │
│   │ dispatch                                  │        │  tui_gateway.entry       │
│ features/   conversation reducer, commands,   │        │   ├─ sessions            │
│             composer history (pure)           │        │   ├─ AIAgent + tools     │
│   │ RuntimeEvent / UserRequest                │ WS or  │   ├─ approvals           │
│ runtime/contracts   AgentRuntime interface    │ stdio  │   └─ slash worker        │
│                                               │◀──────▶│                          │
│ runtime/adapters/hermes                       │ JSON-  │                          │
│   peer · wire (Zod) · normalize · locate      │ RPC    └──────────────────────────┘
│ headless/   non-interactive runner            │
│ infrastructure/ config · logging · sanitize   │
└───────────────────────────────────────────────┘
```

## Layers

- **Contracts** (`src/runtime/contracts`): `AgentRuntime` (optionally `processId()`, the backend's local OS process id, which the sidebar's process tree starts from), `RuntimeCapabilities`, normalized `RuntimeEvent` (with `sessionId`, monotonic `seq`, timestamp and `origin: runtime | app`), and `UserRequest`/`UserResponse` for questions the agent asks.
- **Hermes adapter** (`src/runtime/adapters/hermes`):
  - `json-rpc-peer.ts` — bidirectional newline-delimited JSON-RPC. Integer ids for client calls, string ids (`srq-…`) for server requests. The reader never awaits handlers inline, so an unanswered approval cannot block event delivery.
  - `wire.ts` — permissive Zod schemas for the subset of the wire Zynk consumes and the `USED_*` lists checked by the contract test.
  - `normalize.ts` — maps Hermes events to `RuntimeEvent`, sanitizing text. Unknown events return `null` and are ignored.
  - `adapter.ts` — process lifecycle, handshake (`gateway.ready` → `client.capabilities`), capability discovery from the installed OpenRPC document, and server-request translation with fail-closed defaults.
  - `locate.ts` — finds the Hermes root and interpreter by reading the `hermes` launcher.
- **Features** (`src/features`): pure state. `conversationReducer` builds the transcript from runtime events; `registry.ts` merges Zynk and Hermes commands with collision handling and fuzzy ranking.
- **TUI** (`src/tui`): React on OpenTUI. `App` owns runtime wiring, an event queue flushed every 33 ms (one render per batch), the request queue and overlays.
- **Transport**: Zynk attaches to the profile's running Hermes gateway over WebSocket (`hermes gateway attach --json`, subprotocol `hermes-gateway-v1`) and falls back to a private stdio gateway. See HERMES_INTEGRATION.md.
- **Sidebar** (`src/features/sidebar` for logic, `src/tui/components/sidebar` for views): activity from runtime events and rosters (`subagent.*`, `subagent.list`, `process.list`, `terminal.close`), changes from `git status` and `git diff --numstat HEAD`, session figures from usage and `todo.updated`, and the gateway's OS process tree from `ps` on demand.
- **Setup** (`src/features/setup`): `zynk setup` and `zynk update`. Each step (`hermes`, `skills`, `memory`, `rag`, `distill`) checks and applies itself idempotently through the `hermes` CLI, Docker and the user service manager; it never calls the gateway.
- **Headless** (`src/headless`): same adapter, no renderer; emits text, a final JSON object, or JSONL events.

## Event flow

1. Gateway writes `{"method":"event","params":{type, session_id, payload}}`.
2. Peer → adapter → `normalizeHermesEvent` → `RuntimeEvent` with sequence number.
3. `App` queues events and flushes them into `conversationReducer` in one batch.
4. Components render from state; nothing reads raw frames.

Server requests (`approval`, `clarify`, `secret`, `sudo`) become `UserRequest`s, are queued in `App`, rendered inline above the composer, and resolved with the user's `UserResponse`.

## Decisions

See [adr/](adr/).

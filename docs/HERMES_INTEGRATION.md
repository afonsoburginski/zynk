# Hermes integration

Verified against Hermes Agent v0.21.5 (upstream 46904a3, 2026-09-24) on 2026-11-29.

## Transport
- Zynk spawns `<python> -m tui_gateway.entry` with `PYTHONPATH=<root>` and `HERMES_PYTHON_SRC_ROOT=<root>`, the same way the stock Hermes TUI does. The interpreter and root are read from the `hermes` launcher script (`locate.ts`), never guessed from a venv.
- Newline-delimited JSON-RPC 2.0 over stdio, peer-to-peer. stderr is captured to the Zynk log.

## Handshake
1. Gateway emits event `gateway.ready` (payload: `skin`, `change_events`, `replay_epoch`). Measured ~1.2–1.6 s on an M-series Mac.
2. Zynk calls `client.capabilities {server_requests: true}`; the result lists the server requests the gateway may send.
3. Zynk loads `apps/shared/src/gateway-contract.openrpc.json` from the install to know which methods exist (251 methods in this version) and gates features on them.

## Methods used
| Method | Purpose |
|---|---|
| `session.create` | New session (`cwd`, `cols`, `source: "zynk"`) |
| `session.resume` | Resume stored session, returns projected history |
| `session.list` | Session picker |
| `session.close` | Cleanup on exit (headless) |
| `session.interrupt` | Esc / Ctrl+C / headless timeout |
| `prompt.submit` | Send a turn; result status `streaming`, `queued`, `steered` or `redirected` |
| `commands.catalog` | Commands and skills for the palette |
| `complete.path` | `@` completion (resolved through the session's terminal backend) |
| `complete.slash` | Available; Zynk ranks locally from the catalog |
| `slash.exec` | Run Hermes slash commands; `send`/`skill` results are submitted as prompts, `prefill` fills the composer |

## Events consumed
`session.info`, `session.title`, `session.usage`, `message.start`, `message.delta`, `message.complete`, `thinking.delta`, `reasoning.delta`, `tool.start`, `tool.generating`, `tool.complete`, `todo.updated`, `status.update`, `notification.show`, `error`, `approval.cancelled`, `sessions.changed`. Others are ignored, not guessed.

## Server requests answered
`approval` (`once|session|always|deny`), `clarify`, `secret`, `sudo`. With no UI handler the adapter answers deny / empty.

## Verification
- `tests/contract/hermes-contract.test.ts` asserts every name above is declared by the installed OpenRPC document.
- `tests/integration/hermes-live.test.ts` (opt-in) creates a session, streams a real turn, lists commands and sessions.
- Live TUI check: `scripts/live-frames.tsx`.

## Known limitations
- `reasoning.available` and verbose reasoning are not rendered yet (`showReasoning` config is reserved).
- Subagent methods (`subagent.list`, `subagent.tail`, `subagent.steer`) are discovered but not surfaced in the UI.
- WebSocket transport and event replay (`session.events.since`) are not used; a gateway crash ends the session with a visible error rather than reconnecting.
- ACP adapter: not implemented. Hermes ships `acp_adapter/`; it is the planned secondary adapter.

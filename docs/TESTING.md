# Testing

| Layer                            | Location                    | Runs in CI                                 | Notes                                                                                                                             |
| -------------------------------- | --------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Unit                             | `tests/unit/*.test.ts`      | Yes                                        | JSON-RPC peer, conversation reducer, registry, sanitizer, history, config, normalizer, sidebar (metrics, file tree, `ps` parsing) |
| Component / terminal interaction | `tests/unit/tui.test.tsx`   | Yes                                        | Real `App` on the OpenTUI test renderer with mock keyboard input and `FakeRuntime`; asserts on character frames                   |
| Golden snapshot                  | `tests/unit/__snapshots__/` | Yes                                        | Empty-state frame at 90×24                                                                                                        |
| Contract                         | `tests/contract/`           | When Hermes is installed (skips otherwise) | Every method/event/server request Zynk uses exists in the installed OpenRPC document                                              |
| Integration                      | `tests/integration/`        | No (opt-in, spends tokens)                 | Real gateway: session, streamed turn, commands, sessions                                                                          |
| Live visual                      | `scripts/live-frames.tsx`   | No                                         | Drives the real TUI against Hermes and prints frames                                                                              |
| Benchmarks                       | `scripts/bench.tsx`         | No                                         | See PERFORMANCE.md                                                                                                                |

`FakeRuntime` proves UI behavior only. Compatibility claims rest on the contract and integration tests.

## Current results (2026-12-01, Linux x64)

- `bun test`: 190 pass, 1 skip, 0 fail.
- `bun run test:integration`: 1 pass (26 s, real model, gateway attached over WebSocket).
- CI also installs the packed tarball with `bun add -g` and runs `zynk --version`.

## Gaps

- No PTY-level test against a real terminal emulator yet (tmux, iTerm2, Kitty behaviors, bracketed paste over a real PTY).
- Approval, clarify, secret and sudo flows are tested against `FakeRuntime`, not yet triggered from a real Hermes turn.

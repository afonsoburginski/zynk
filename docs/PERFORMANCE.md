# Performance

Method: `bun run scripts/bench.tsx` on an 8 GB Apple Silicon Mac, Bun 1.3.13, OpenTUI 0.9.0 test renderer at 120×40. Excludes model and network latency.

| Measurement                                          | Result (2026-11-29)             | Target                |
| ---------------------------------------------------- | ------------------------------- | --------------------- |
| Reducer: 20,000 deltas into one message              | 4 ms                            | —                     |
| First frame (test renderer, before runtime connects) | 44 ms                           | Warm startup < 500 ms |
| Keystroke → rendered frame                           | p50 0.43 ms, p95 2.0 ms         | p95 < 50 ms ✓         |
| Streaming frame with 2,000 transcript items          | p50 24 ms, p95 32 ms, max 50 ms | No visible flicker    |
| Full render of 2,000 items                           | 100 ms                          | —                     |
| Process RSS after benchmark                          | 315 MB                          | Bounded               |

Hermes gateway readiness (`gateway.ready`) took 1.2–1.6 s in manual runs; it is Python startup and not counted as UI startup.

## Techniques in place

- Runtime events are queued and flushed every 33 ms, so a burst of deltas is one React render.
- Message components are memoized; only the streaming message changes per flush.
- OpenTUI's Markdown renderable streams natively (`streaming` flag) instead of re-parsing on our side.

## Known bottleneck

Streaming frame cost grows with transcript length because every item stays mounted. Planned: window the transcript (mount the last N items plus the viewport) before Phase 3. Long-session memory has not been profiled beyond this benchmark.

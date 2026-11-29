/** Local UI benchmarks (no model or network latency). Results are recorded in docs/PERFORMANCE.md. */
import { conversationReducer, initialConversation } from "../src/features/conversation/store"
import type { RuntimeEvent } from "../src/runtime/contracts/events"
import { renderApp } from "../tests/support/harness"
import { FakeRuntime } from "../tests/support/fake-runtime"

const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)]!
let seq = 0
const ev = (b: any): RuntimeEvent => ({ ...b, sessionId: "s1", seq: ++seq, at: 0, origin: "runtime" })

// 1. Reducer throughput: 20k deltas into one message.
let s = conversationReducer(initialConversation, {
  type: "session.loaded",
  sessionId: "s1",
  info: {},
  history: [],
})
s = conversationReducer(s, { type: "user.submit", text: "x" })
let t0 = performance.now()
for (let i = 0; i < 20000; i++)
  s = conversationReducer(s, { type: "runtime", event: ev({ type: "message.delta", text: "tok " }) })
console.log(`reducer: 20000 deltas in ${(performance.now() - t0).toFixed(1)}ms`)

// 2. Render: transcript of 2000 items, then per-frame cost while streaming.
const rt = new FakeRuntime()
t0 = performance.now()
const t = await renderApp(rt, { width: 120, height: 40 })
await t.renderOnce()
console.log(`first frame (test renderer): ${(performance.now() - t0).toFixed(1)}ms`)
while (!t.captureCharFrame().includes("Ask anything")) {
  await t.renderOnce()
  await Bun.sleep(5)
}
for (let i = 0; i < 1000; i++) {
  rt.emit({ type: "message.complete", text: `answer ${i}\n\n- item\n- \`code\``, status: "complete" })
  rt.emit({ type: "tool.start", toolId: `t${i}`, name: "read_file", preview: `file${i}.ts` })
}
await Bun.sleep(100)
t0 = performance.now()
await t.renderOnce()
console.log(`render with 2000 transcript items: ${(performance.now() - t0).toFixed(1)}ms`)
const frames: number[] = []
rt.emit({ type: "turn.start" })
for (let i = 0; i < 200; i++) {
  rt.emit({ type: "message.delta", text: `streamed token ${i} ` })
  await Bun.sleep(35)
  const f0 = performance.now()
  await t.renderOnce()
  frames.push(performance.now() - f0)
}
console.log(
  `streaming frame p50=${pct(frames, 0.5).toFixed(2)}ms p95=${pct(frames, 0.95).toFixed(2)}ms max=${Math.max(...frames).toFixed(2)}ms`,
)
const keys: number[] = []
for (let i = 0; i < 100; i++) {
  const k0 = performance.now()
  t.mockInput.pressKey("a")
  await t.renderOnce()
  keys.push(performance.now() - k0)
}
console.log(`keystroke→frame p50=${pct(keys, 0.5).toFixed(2)}ms p95=${pct(keys, 0.95).toFixed(2)}ms`)
console.log(`rss=${(process.memoryUsage().rss / 1e6).toFixed(0)}MB`)
await t.dispose().catch(() => {})
process.exit(0)

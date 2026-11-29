/** Drives the real TUI against the installed Hermes and prints character frames (manual visual check). */
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false
import { HermesRuntime } from "../src/runtime/adapters/hermes/adapter"
import { renderApp } from "../tests/support/harness"

const prompt =
  Bun.argv[2] ?? "Read package.json with a tool and tell me the name field in one short sentence."
const runtime = new HermesRuntime({ cwd: process.cwd(), log: () => {} })
const t = await renderApp(runtime, {
  width: Number(process.env.COLS ?? 100),
  height: Number(process.env.ROWS ?? 30),
  cwd: process.cwd(),
})
const settle = async (ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    await t.renderOnce()
    await Bun.sleep(50)
  }
}
const frame = (label: string) => console.log(`\n===== ${label} =====\n${t.captureCharFrame()}`)
const until = async (pred: (f: string) => boolean, ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    await t.renderOnce()
    if (pred(t.captureCharFrame())) return true
    await Bun.sleep(100)
  }
  return false
}

await until((f) => f.includes("Ask anything"), 30000)
frame("ready")
await t.mockInput.typeText("/he")
await settle(300)
frame("slash suggestions")
for (let i = 0; i < 3; i++) t.mockInput.pressKey("BACKSPACE")
await t.mockInput.typeText(prompt)
await settle(200)
t.mockInput.pressEnter()
await until((f) => f.includes("esc to interrupt"), 20000)
await settle(600)
frame("streaming")
await until((f) => !f.includes("esc to interrupt"), 120000)
await settle(500)
frame("complete")
t.mockInput.pressKey("o", { ctrl: true })
await settle(300)
frame("tools expanded")
t.mockInput.pressKey("k", { ctrl: true })
await settle(300)
frame("palette")
t.mockInput.pressEscape()
await runtime.stop()
await t.dispose().catch(() => {})
process.exit(0)

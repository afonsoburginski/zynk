/** Drives the real TUI against the installed Hermes and prints character frames (manual visual check). */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
import { HermesRuntime } from "../src/runtime/adapters/hermes/adapter"
import { renderApp } from "../tests/support/harness"

const prompt =
  Bun.argv[2] ??
  "Look at package.json and the src folder structure, count the .tsx files with a search, then answer in two short sentences."
const cwd = process.env.ZYNK_CWD ?? process.cwd()
const runtime = new HermesRuntime({ cwd, log: () => {} })
const t = await renderApp(runtime, {
  width: Number(process.env.COLS ?? 110),
  height: Number(process.env.ROWS ?? 34),
  cwd,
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

await until((f) => f.includes("skills") && f.includes("⎇"), 30000)
await settle(1200)
frame("ready")
await t.mockInput.typeText("/mo")
await settle(400)
frame("slash options")
t.mockInput.pressKey("u", { ctrl: true })
await settle(200)
await t.mockInput.typeText(prompt)
t.mockInput.pressEnter()
await until((f) => f.includes("esc interrupt") && f.includes("action"), 30000)
await settle(300)
frame("working")
await until((f) => f.includes("tokens out") || f.includes("done  "), 180000)
await settle(600)
frame("complete")
await runtime.stop()
await t.dispose().catch(() => {})
process.exit(0)

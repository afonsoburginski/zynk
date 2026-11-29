;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
import { HermesRuntime } from "../src/runtime/adapters/hermes/adapter"
import { renderApp } from "../tests/support/harness"
const cwd = "/Users/admin/Developer/zynk"
const rt = new HermesRuntime({ cwd, log: () => {} })
const t = await renderApp(rt, { width: 118, height: 36, cwd })
const settle = async (ms: number) => {
  const e = Date.now() + ms
  while (Date.now() < e) {
    await t.renderOnce()
    await Bun.sleep(40)
  }
}
const until = async (p: (f: string) => boolean, ms: number) => {
  const e = Date.now() + ms
  while (Date.now() < e) {
    await t.renderOnce()
    if (p(t.captureCharFrame())) return true
    await Bun.sleep(80)
  }
  return false
}
const show = (l: string) =>
  console.log(
    `\n===== ${l}\n` +
      t
        .captureCharFrame()
        .split("\n")
        .map((x) => x.replace(/\s+$/, ""))
        .join("\n"),
  )
await until((f) => f.includes("skills") && f.includes("⎇"), 40000)
await settle(800)
show("welcome")
await t.mockInput.typeText("/model")
await settle(250)
t.mockInput.pressEnter()
await until((f) => f.includes("Select model"), 40000)
await settle(400)
show("model picker")
for (let i = 0; i < 3; i++) await t.mockMouse.scroll(80, 14, "down")
await settle(300)
show("after 3 scroll ticks")
t.mockInput.pressKey("TAB")
await settle(100)
t.mockInput.pressKey("ARROW_DOWN")
await settle(300)
show("providers pane, next provider")
await t.mockInput.typeText("opus 5")
await settle(400)
show("search 'opus 5'")
await rt.stop()
await t.dispose().catch(() => {})
process.exit(0)

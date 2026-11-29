;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
import { HermesRuntime } from "../src/runtime/adapters/hermes/adapter"
import { renderApp } from "../tests/support/harness"
const cwd = "/Users/admin/Developer/zynk"
const rt = new HermesRuntime({ cwd, log: () => {} })
const t = await renderApp(rt, { width: 110, height: 34, cwd })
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
const show = (label: string) =>
  console.log(
    `\n===== ${label}\n` +
      t
        .captureCharFrame()
        .split("\n")
        .filter((l) => l.trim())
        .join("\n"),
  )
const run = async (cmd: string) => {
  t.mockInput.pressKey("u", { ctrl: true })
  await settle(100)
  await t.mockInput.typeText(cmd)
  await settle(250)
  t.mockInput.pressEnter()
}
await until((f) => f.includes("skills") && f.includes("⎇"), 40000)
await run("/model")
await until((f) => f.includes("Search models"), 40000)
await settle(400)
show("/model picker")
t.mockInput.pressEscape()
await settle(200)
await run("/reasoning")
await until((f) => f.includes("Reasoning effort"), 20000)
await settle(300)
show("/reasoning")
t.mockInput.pressEscape()
await settle(200)
await run("/tools")
await until((f) => f.includes("Toolsets"), 20000)
await settle(300)
show("/tools")
t.mockInput.pressEscape()
await settle(200)
await run("/plugins")
await until((f) => f.includes("Plugins"), 20000)
await settle(300)
show("/plugins")
t.mockInput.pressEscape()
await settle(200)
await run("/usage")
await until((f) => f.includes("API calls") || f.includes("/usage:"), 20000)
await settle(300)
show("/usage")
await rt.stop()
await t.dispose().catch(() => {})
process.exit(0)

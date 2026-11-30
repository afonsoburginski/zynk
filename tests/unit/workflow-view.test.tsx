import { describe, expect, test } from "bun:test"
import { testRender } from "@opentui/react/test-utils"
import { resolveTheme } from "../../src/design-system/themes"
import { conversationReducer, initialConversation } from "../../src/features/conversation/store"
import type { RuntimeEvent, RuntimeEventBody } from "../../src/runtime/contracts/events"
import { WorkflowView } from "../../src/tui/overlays/WorkflowView"
import { ThemeProvider } from "../../src/tui/theme-context"

let seq = 0
const ev = (body: RuntimeEventBody): RuntimeEvent =>
  ({
    ...body,
    sessionId: "s1",
    seq: ++seq,
    at: Date.now() - 5000 + seq * 100,
    origin: "runtime",
  }) as RuntimeEvent

function stateWithTools() {
  let s = conversationReducer(initialConversation, {
    type: "session.loaded",
    sessionId: "s1",
    info: {},
    history: [],
  })
  s = conversationReducer(s, { type: "user.submit", text: "run the build" })
  for (const body of [
    {
      type: "tool.start",
      toolId: "a",
      name: "terminal",
      label: "bun run build",
      args: { command: "bun run build" },
    },
    { type: "tool.complete", toolId: "a", name: "terminal", durationS: 3, resultText: "built in 3s" },
    { type: "tool.start", toolId: "b", name: "read_file", label: "package.json" },
  ] as RuntimeEventBody[])
    s = conversationReducer(s, { type: "runtime", event: ev(body) })
  return s
}

async function open(keys: (m: any) => Promise<void> | void = () => {}) {
  const setup = await testRender(
    <ThemeProvider theme={resolveTheme("graphite")}>
      <WorkflowView state={stateWithTools()} width={110} height={34} onClose={() => {}} />
    </ThemeProvider>,
    { width: 110, height: 34 },
  )
  await setup.renderOnce()
  await keys(setup)
  await setup.renderOnce()
  if (process.env.DUMP) console.log(setup.captureCharFrame())
  return setup.captureCharFrame()
}

describe("WorkflowView inspector", () => {
  test("g on a turn shows it as a pipeline graph from prompt through its actions", async () => {
    const frame = await open(async (s) => {
      s.mockInput.pressKey("g")
    })
    expect(frame).toContain("Pipeline")
    expect(frame).toContain("╭")
    expect(frame).toContain("prompt")
    expect(frame).toContain("terminal bun run")
  })

  test("shows the Gantt for the selected turn with its actions", async () => {
    const frame = await open()
    expect(frame).toContain("Gantt")
    expect(frame).toContain("bun run build")
    expect(frame).toContain("0s")
  })

  test("selecting a tool shows its input and result; g flips to details", async () => {
    const frame = await open(async (s) => {
      s.mockInput.pressArrow("down")
      await s.renderOnce()
      s.mockInput.pressKey("g")
      await s.renderOnce()
      s.mockInput.pressKey("g")
    })
    expect(frame).toContain("terminal")
    expect(frame).toContain('"command": "bun run build"')
    expect(frame).toContain("built in 3s")
  })
})

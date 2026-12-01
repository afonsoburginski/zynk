/**
 * Prints the app with the sidebar on, after one scripted turn that leaves a subagent running, for
 * design review without Hermes.
 * Usage: bun run scripts/sidebar-frame.tsx [width] [height] [theme]
 */
import { renderApp } from "../tests/support/harness"
import { FakeRuntime } from "../tests/support/fake-runtime"

const width = Number(process.argv[2] ?? 150)
const height = Number(process.argv[3] ?? 44)
const runtime = new FakeRuntime()
runtime.pid = process.pid
runtime.script = [
  { type: "turn.start" },
  {
    type: "todo.update",
    todos: [
      { id: "1", content: "Read the adapter", status: "completed" },
      { id: "2", content: "Attach over WebSocket", status: "in_progress" },
      { id: "3", content: "Run the gate once", status: "pending" },
    ],
  },
  { type: "tool.start", toolId: "t1", name: "read_file", preview: "src/runtime/adapters/hermes/adapter.ts" },
  { type: "tool.complete", toolId: "t1", name: "read_file", durationS: 0.2 },
  { type: "tool.start", toolId: "t2", name: "terminal", preview: "bun test" },
  {
    type: "subagent.activity",
    subagentId: "sa1",
    goal: "Review the adapter",
    running: true,
    toolName: "read_file",
  },
  { type: "subagent.activity", subagentId: "sa2", goal: "Check the docs", running: true },
  {
    type: "subagent.activity",
    subagentId: "sa2",
    goal: "Check the docs",
    running: false,
    status: "completed",
  },
  { type: "message.delta", text: "Working on it." },
  {
    type: "message.complete",
    text: "Working on it.",
    status: "complete",
    usage: { contextPercent: 41, inputTokens: 182_400, outputTokens: 9_340, costUsd: 0.42 },
  },
] as typeof runtime.script

const { renderOnce, captureCharFrame, mockInput } = await renderApp(runtime, {
  width,
  height,
  cwd: process.cwd(),
  sidebar: { enabled: true },
})
await mockInput.typeText("go")
mockInput.pressEnter()
let frame = ""
for (let i = 0; i < 60; i++) {
  await Bun.sleep(50)
  await renderOnce()
  frame = captureCharFrame()
  if (frame.includes("Working on it") && frame.includes("SESSION")) break
}
console.log(frame)
process.exit(0)

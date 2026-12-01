import { describe, expect, test } from "bun:test"
import { HermesRuntime } from "../../src/runtime/adapters/hermes/adapter"
import type { HermesInstall } from "../../src/runtime/adapters/hermes/locate"

/** Routes the adapter's gateway calls to canned results; no Hermes process is started. */
function runtimeWith(responses: Record<string, unknown>) {
  const runtime = new HermesRuntime({
    install: { root: "/unused", python: "python3", source: "default" } as unknown as HermesInstall,
  })
  const calls: { method: string; params: unknown }[] = []
  ;(runtime as unknown as { peer: unknown }).peer = {
    call: async (method: string, params: unknown) => {
      calls.push({ method, params })
      if (!(method in responses)) throw new Error(`unexpected ${method}`)
      return responses[method]
    },
  }
  return { runtime, calls }
}

describe("HermesRuntime typed subagent and spawn tree methods", () => {
  test("a saved tree shows running agents as incomplete, ending at the tree's own finish time", async () => {
    const { runtime } = runtimeWith({
      "spawn_tree.load": {
        finished_at: 1_000,
        subagents: [
          { id: "a", parentId: "root", depth: 1, goal: "index", status: "running", startedAt: 900 },
          { id: "b", goal: "done part", status: "done", startedAt: 950, durationSeconds: 4 },
        ],
      },
    })
    const nodes = await runtime.loadSpawnTree("/trees/1")
    expect(nodes[0]).toMatchObject({ id: "a", parentId: "root", status: "incomplete", durationS: 100 })
    expect(nodes[1]).toMatchObject({ id: "b", status: "done", durationS: 4 })
  })

  test("labels, goals, models and statuses come back with terminal escapes removed", async () => {
    const { runtime } = runtimeWith({
      "spawn_tree.list": {
        entries: [{ path: "/trees/1", label: "build\u001b]0;evil\u0007 run", started_at: 1_700_000_000 }],
      },
      "subagent.list": {
        subagents: [
          { subagent_id: "s1", goal: "fix\u001b[2J", status: "running", model: "m\u0007", depth: 0 },
        ],
      },
    })
    const [entry] = await runtime.listSpawnTrees(30)
    expect(entry!.label).toBe("build run")
    const [agent] = await runtime.listSubagents("sid")
    expect(agent).toMatchObject({ id: "s1", goal: "fix", model: "m", status: "running" })
  })

  test("tail text is sanitized and a subagent call names the session and agent", async () => {
    const { runtime, calls } = runtimeWith({
      "subagent.tail": { available: true, text: "line\u001b[31m red", truncated: true },
    })
    const tail = await runtime.tailSubagent("sid", "s1")
    expect(tail).toEqual({ available: true, text: "line red", truncated: true })
    expect(calls[0]).toEqual({ method: "subagent.tail", params: { session_id: "sid", subagent_id: "s1" } })
  })

  test("pasteLimits reads config.get full and falls back to Hermes defaults", async () => {
    const { runtime } = runtimeWith({ "config.get": { config: { paste_collapse_threshold: 0 } } })
    expect(await runtime.pasteLimits()).toEqual({ lines: 0, chars: 2000 })
  })
})

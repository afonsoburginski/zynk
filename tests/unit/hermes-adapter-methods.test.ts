import { describe, expect, test } from "bun:test"
import { HermesRuntime } from "../../src/runtime/adapters/hermes/adapter"
import { RpcError } from "../../src/runtime/adapters/hermes/json-rpc-peer"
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
      const response = responses[method]
      if (response instanceof Error) throw response
      return response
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

describe("HermesRuntime commands over the gateway", () => {
  const ui = {
    output: () => {},
    notice: () => {},
    openPicker: () => {},
    openModelPicker: () => {},
    submitPrompt: async () => {},
    updateInfo: () => {},
    lastUserText: () => undefined,
    refreshCommands: () => {},
    adoptSession: () => {},
  }

  test("a client command whose method the gateway does not serve falls back to slash.exec", async () => {
    const { runtime } = runtimeWith({
      "session.status": new RpcError(-32601, "unknown method: session.status"),
    })
    expect(await runtime.runClientCommand("sid", "/status", ui as never)).toBe(false)
  })

  test("a command the gateway does not execute says so in words", async () => {
    const { runtime } = runtimeWith({ "slash.exec": new RpcError(4000, "unsupported_command") })
    await expect(runtime.runCommand("sid", "/statusbar")).rejects.toThrow("does not run this command")
  })

  test("background processes come back sanitized with their output tail", async () => {
    const { runtime, calls } = runtimeWith({
      "process.list": {
        processes: [
          {
            session_id: "p1",
            command: "bun run dev\u001b[2J",
            pid: 42,
            uptime_seconds: 90,
            status: "running",
            output_tail: "ready",
          },
        ],
      },
    })
    expect(await runtime.listProcesses("sid")).toEqual([
      { id: "p1", command: "bun run dev", pid: 42, uptimeS: 90, status: "running", outputTail: "ready" },
    ])
    expect(calls[0]).toEqual({ method: "process.list", params: { session_id: "sid" } })
  })
})

describe("HermesRuntime stored sessions", () => {
  test("over the gateway the list asks for stored sessions, with the folder filter when given", async () => {
    const { runtime, calls } = runtimeWith({
      "session.list": {
        sessions: [{ id: "s1", title: "fix\u001b[2J", cwd: "/repo", git_branch: "main", last_active_at: 5, running: false }],
      },
    })
    const [row] = await runtime.listSessions(10, { workspace: "/repo" })
    expect(calls[0]).toEqual({
      method: "session.list",
      params: { limit: 10, scope: "stored", picker: true, workspace: "/repo" },
    })
    expect(row).toMatchObject({ id: "s1", title: "fix", cwd: "/repo", gitBranch: "main", lastActiveAt: 5 })
  })

  test("the private gateway cannot filter by folder, so that list is empty and never asked", async () => {
    const { runtime, calls } = runtimeWith({})
    runtime.transport = "stdio"
    expect(runtime.filtersSessionsByWorkspace).toBe(false)
    expect(await runtime.listSessions(10, { workspace: "/repo" })).toEqual([])
    expect(calls).toEqual([])
  })

  test("stored messages keep user and assistant text only, sanitized", async () => {
    const { runtime, calls } = runtimeWith({
      "session.transcript": {
        rows: [
          { role: "user", text: "hi\u001b[31m", timestamp: 1, row_kind: "message" },
          { role: "tool", text: "ls", row_kind: "message" },
          { role: "assistant", text: "summary", row_kind: "compaction" },
          { role: "assistant", text: "   ", row_kind: "message" },
          { role: "assistant", text: "hello", row_kind: "message" },
        ],
      },
    })
    expect(await runtime.readSessionMessages("s1", 40)).toEqual([
      { role: "user", text: "hi", timestamp: 1 },
      { role: "assistant", text: "hello", timestamp: undefined },
    ])
    expect(calls[0]!.params).toEqual({ session_id: "s1", limit: 40, order: "latest" })
  })
})

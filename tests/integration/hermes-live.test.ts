/**
 * Real Hermes integration. Opt-in (ZYNK_INTEGRATION=1) because it spends model tokens.
 * This, not the fake runtime, is the evidence that the adapter works against the installed gateway.
 */
import { describe, expect, test } from "bun:test"
import { HermesRuntime } from "../../src/runtime/adapters/hermes/adapter"
import type { RuntimeEvent } from "../../src/runtime/contracts/events"

const enabled = process.env.ZYNK_INTEGRATION === "1"

describe.skipIf(!enabled)("Hermes live", () => {
  test(
    "create session, stream a turn, list commands and sessions",
    async () => {
      const runtime = new HermesRuntime({ cwd: process.cwd() })
      const caps = await runtime.start()
      expect(caps.sessions).toBe(true)
      expect(caps.serverRequests.has("approval")).toBe(true)
      const session = await runtime.createSession({ cwd: process.cwd() })
      const events: RuntimeEvent[] = []
      const done = new Promise<void>((resolve) =>
        runtime.onEvent((e) => {
          events.push(e)
          if (e.type === "message.complete") resolve()
        }),
      )
      expect(await runtime.submit(session.id, "Reply with exactly: pong")).toBe("streaming")
      await done
      const complete = events.find((e) => e.type === "message.complete")!
      expect(complete.type === "message.complete" && complete.text.toLowerCase()).toContain("pong")
      expect(events.some((e) => e.type === "message.delta")).toBe(true)
      expect((await runtime.listCommands(session.id)).length).toBeGreaterThan(5)
      expect((await runtime.listSessions(5)).length).toBeGreaterThan(0)
      await runtime.closeSession(session.id)
      await runtime.stop()
    },
    { timeout: 120_000 },
  )
})

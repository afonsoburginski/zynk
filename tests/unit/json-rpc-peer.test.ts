import { describe, expect, test } from "bun:test"
import { JsonRpcPeer, RpcError, type LineChannel } from "../../src/runtime/adapters/hermes/json-rpc-peer"

function pair() {
  const written: string[] = []
  let push: (line: string | null) => void = () => {}
  const queue: (string | null)[] = []
  let wake: (() => void) | null = null
  push = (line) => {
    queue.push(line)
    wake?.()
  }
  const lines: AsyncIterable<string> = {
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (queue.length === 0) await new Promise<void>((r) => (wake = r))
        const next = queue.shift()
        if (next === null || next === undefined) return
        yield next
      }
    },
  }
  const channel: LineChannel = { write: (l) => written.push(l), lines }
  return { channel, written, push }
}

describe("JsonRpcPeer", () => {
  test("resolves calls by integer id", async () => {
    const { channel, written, push } = pair()
    const peer = new JsonRpcPeer(channel)
    void peer.run()
    const p = peer.call("session.create", { cwd: "/x" })
    const sent = JSON.parse(written[0]!)
    expect(sent).toMatchObject({ jsonrpc: "2.0", method: "session.create", params: { cwd: "/x" } })
    push(JSON.stringify({ jsonrpc: "2.0", id: sent.id, result: { session_id: "a" } }))
    expect(await p).toEqual({ session_id: "a" })
    push(null)
  })

  test("rejects with RpcError on error frames", async () => {
    const { channel, written, push } = pair()
    const peer = new JsonRpcPeer(channel)
    void peer.run()
    const p = peer.call("x")
    push(
      JSON.stringify({
        jsonrpc: "2.0",
        id: JSON.parse(written[0]!).id,
        error: { code: 4001, message: "nope" },
      }),
    )
    await expect(p).rejects.toBeInstanceOf(RpcError)
    push(null)
  })

  test("answers server requests without blocking the reader", async () => {
    const { channel, written, push } = pair()
    const peer = new JsonRpcPeer(channel)
    let release: (v: unknown) => void = () => {}
    peer.onRequest(() => new Promise((r) => (release = r)))
    const events: string[] = []
    peer.onNotification((m) => events.push(m))
    void peer.run()
    push(JSON.stringify({ jsonrpc: "2.0", id: "srq-1", method: "approval", params: {} }))
    // A notification after an unanswered request must still be delivered.
    push(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "x" } }))
    await Bun.sleep(5)
    expect(events).toEqual(["event"])
    release({ choice: "deny" })
    await Bun.sleep(5)
    expect(JSON.parse(written.at(-1)!)).toEqual({ jsonrpc: "2.0", id: "srq-1", result: { choice: "deny" } })
    push(null)
  })

  test("times out and rejects pending calls on close", async () => {
    const { channel, push } = pair()
    const peer = new JsonRpcPeer(channel)
    void peer.run()
    await expect(peer.call("slow", {}, 10)).rejects.toThrow(/timed out/)
    const pending = peer.call("never")
    push(null)
    await expect(pending).rejects.toThrow(/closed/)
    expect(peer.pendingCount).toBe(0)
  })

  test("reports malformed frames instead of throwing", async () => {
    const { channel, push } = pair()
    const errors: string[] = []
    const peer = new JsonRpcPeer(channel, { onProtocolError: (_l, r) => errors.push(r) })
    void peer.run()
    push("not json")
    push(JSON.stringify({ jsonrpc: "2.0", id: 999, result: 1 }))
    await Bun.sleep(5)
    expect(errors).toEqual(["invalid JSON", "unmatched response"])
    push(null)
  })
})

/**
 * Verifies that every method, event and server request Zynk depends on is declared by the
 * installed Hermes gateway contract. Skips (with a reason) when Hermes isn't installed.
 */
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { contractPath, locateHermes } from "../../src/runtime/adapters/hermes/locate"
import { USED_EVENTS, USED_METHODS, USED_SERVER_REQUESTS } from "../../src/runtime/adapters/hermes/wire"

const install = locateHermes()
const path = contractPath(install.root)
const available = existsSync(path)

describe.skipIf(!available)(`Hermes contract (${path})`, () => {
  const doc = available
    ? (JSON.parse(readFileSync(path, "utf8")) as {
        methods: { name: string }[]
        "x-notifications": { name: string }[]
        "x-server-requests": { name: string }[]
      })
    : null

  test("declares every method Zynk calls", () => {
    const methods = new Set(doc!.methods.map((m) => m.name))
    expect(USED_METHODS.filter((m) => !methods.has(m))).toEqual([])
  })

  test("declares every event Zynk consumes", () => {
    const events = new Set(doc!["x-notifications"].map((n) => n.name))
    // gateway.ready is emitted at boot by entry.py and may be outside the per-session catalog.
    const missing = USED_EVENTS.filter((e) => !events.has(e) && e !== "gateway.ready")
    expect(missing).toEqual([])
  })

  test("declares every server request Zynk answers", () => {
    const requests = new Set(doc!["x-server-requests"].map((r) => r.name))
    expect(USED_SERVER_REQUESTS.filter((r) => !requests.has(r))).toEqual([])
  })
})

/**
 * Verifies that every method, event and server request Zynk depends on is declared by the
 * installed Hermes gateway contract. Skips (with a reason) when Hermes isn't installed.
 */
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { contractPath, locateHermes } from "../../src/runtime/adapters/hermes/locate"
import {
  CLIENT_COMMAND_METHODS,
  USED_CANONICAL_EVENTS,
  USED_CANONICAL_METHODS,
  USED_EVENTS,
  USED_METHODS,
  USED_SERVER_REQUESTS,
} from "../../src/runtime/adapters/hermes/wire"

const install = locateHermes()
const path = contractPath(install.root)
const available = existsSync(path)

describe.skipIf(!available)(`Hermes contract (${path})`, () => {
  const doc = available
    ? (JSON.parse(readFileSync(path, "utf8")) as {
        methods: { name: string }[]
        "x-notifications": { name: string }[]
        "x-server-requests": { name: string }[]
        "x-canonical-methods"?: { name: string }[]
      })
    : null

  test("declares every method Zynk calls", () => {
    const methods = new Set(doc!.methods.map((m) => m.name))
    expect(USED_METHODS.filter((m) => !methods.has(m))).toEqual([])
    expect(CLIENT_COMMAND_METHODS.filter((m) => !methods.has(m))).toEqual([])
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

  test("declares every canonical method Zynk calls over WebSocket", () => {
    const canonical = new Set((doc!["x-canonical-methods"] ?? []).map((m) => m.name))
    expect(USED_CANONICAL_METHODS.filter((m) => !canonical.has(m))).toEqual([])
  })

  test("publishes approvals and clarifies as events (gateway source)", () => {
    const source = readFileSync(`${install.root}/gateway/session_pending_controls.py`, "utf8")
    expect(
      USED_CANONICAL_EVENTS.filter((e) => !source.includes(`'${e}'`) && !source.includes(`"${e}"`)),
    ).toEqual([])
  })
})

describe.skipIf(!available)("Hermes launch environment", () => {
  test("bootstrap shim can build the hermes --tui environment", () => {
    const probe = [
      "import hermes_bootstrap; hermes_bootstrap.harden_import_path()",
      "from tools.environments.local import build_subprocess_env",
      "from hermes_cli.config import apply_terminal_config_to_env",
      "from hermes_cli import main_tui_launch",
      "assert callable(main_tui_launch._apply_tui_python_env)",
      "print('ok')",
    ].join("\n")
    const result = Bun.spawnSync([install.python, "-c", probe], {
      env: { ...process.env, PYTHONPATH: install.root, HERMES_PYTHON_SRC_ROOT: install.root },
    })
    expect(result.stdout.toString().trim()).toBe("ok")
  })
})

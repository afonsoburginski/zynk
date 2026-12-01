import { describe, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  buildPalette,
  filterPalette,
  fuzzyScore,
  matchScore,
  resolveSlash,
} from "../../src/features/commands/registry"
import {
  HistoryCursor,
  collapsePaste,
  expandPastes,
  pasteLimitsFromConfig,
} from "../../src/features/composer/history"
import { loadConfig } from "../../src/infrastructure/configuration/config"
import { redactSecrets, sanitizeTerminalText } from "../../src/infrastructure/security/sanitize"
import { normalizeHermesEvent } from "../../src/runtime/adapters/hermes/normalize"
import { hermesCommand, locateHermes } from "../../src/runtime/adapters/hermes/locate"

describe("sanitizeTerminalText", () => {
  test("strips CSI, OSC (title, clipboard) and control characters, keeps text and newlines", () => {
    const hostile = "ok\u001b[2J\u001b]0;pwned\u0007\u001b]52;c;ZXZpbA==\u0007 line\r\nnext\u0007\u0000"
    expect(sanitizeTerminalText(hostile)).toBe("ok line\nnext")
  })
  test("keeps unicode and tabs", () => {
    expect(sanitizeTerminalText("日本語\tok ✓")).toBe("日本語\tok ✓")
  })
})

describe("redactSecrets", () => {
  test("redacts common token shapes", () => {
    const out = redactSecrets(
      "key sk-abcdefghijklmnopqrstuvwx and ghp_abcdefghijklmnopqrstuvwxyz12 Bearer abc.def.ghijklmnopqrstu",
    )
    expect(out).not.toContain("sk-abc")
    expect(out).not.toContain("ghp_")
    expect(out).toContain("Bearer [redacted]")
  })
})

describe("command registry", () => {
  const palette = buildPalette([
    { name: "new", description: "Runtime new", category: "Session", source: "runtime" },
    { name: "model", description: "Switch model", category: "Session", source: "runtime" },
  ])
  test("prefixes runtime commands that collide with app commands", () => {
    expect(palette.map((p) => p.name)).toContain("hermes:new")
    expect(palette.map((p) => p.name)).toContain("model")
  })
  test("resolves app, alias and forced-runtime commands", () => {
    expect(resolveSlash("/new")).toMatchObject({ scope: "app" })
    expect(resolveSlash("/exit")).toMatchObject({ scope: "app", command: { id: "quit" } })
    expect(resolveSlash("/hermes:new now")).toEqual({ scope: "runtime", line: "/new now" })
    expect(resolveSlash("/model sonnet")).toEqual({ scope: "runtime", line: "/model sonnet" })
  })
  test("bare / lists Zynk, then Hermes commands, then skills", () => {
    const mixed = buildPalette([
      { name: "ab-testing", description: "skill", category: "Skills", source: "skill" },
      { name: "model", description: "Switch model", category: "Session", source: "runtime" },
    ])
    const order = filterPalette(mixed, "").map((e) =>
      e.scope === "app" ? "app" : e.skill ? "skill" : "runtime",
    )
    expect(order.indexOf("skill")).toBeGreaterThan(order.lastIndexOf("runtime"))
    expect(order.lastIndexOf("app")).toBeLessThan(order.indexOf("runtime"))
  })

  test("multi-word search matches every token across fields", () => {
    expect(matchScore("opus 5", "claude-opus-5-5", "Anthropic")).not.toBeNull()
    expect(matchScore("anthropic opus", "claude-opus-5-5", "Anthropic")).not.toBeNull()
    expect(matchScore("opus gemini", "claude-opus-5-5", "Anthropic")).toBeNull()
  })

  test("fuzzy ranks prefixes first and rejects non-subsequences", () => {
    expect(fuzzyScore("mo", "model")!).toBeGreaterThan(fuzzyScore("mo", "memo")!)
    expect(fuzzyScore("xyz", "model")).toBeNull()
    expect(filterPalette(palette, "mod")[0]?.name).toBe("model")
  })
})

describe("composer history and paste", () => {
  test("history cursor restores the live draft", () => {
    const h = new HistoryCursor(["one", "two"])
    expect(h.previous("draft")).toBe("two")
    expect(h.previous("")).toBe("one")
    expect(h.previous("")).toBeUndefined()
    expect(h.next()).toBe("two")
    expect(h.next()).toBe("draft")
  })
  test("paste limits follow the Hermes config; 0 disables collapsing", () => {
    const store = { placeholders: new Map<string, string>() }
    const big = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n")
    const off = pasteLimitsFromConfig({ paste_collapse_threshold: 0, paste_collapse_char_threshold: 0 })
    expect(off).toEqual({ lines: 0, chars: 0 })
    expect(collapsePaste(big, store, off)).toBeNull()
    expect(pasteLimitsFromConfig(undefined)).toEqual({ lines: 5, chars: 2000 })
    expect(pasteLimitsFromConfig({ paste_collapse_threshold: "12" }).lines).toBe(12)
  })

  test("large pastes collapse to a token and expand on submit", () => {
    const store = { placeholders: new Map<string, string>() }
    const big = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n")
    const token = collapsePaste(big, store)!
    expect(token).toContain("40 lines")
    expect(collapsePaste("short", store)).toBeNull()
    expect(expandPastes(`see ${token}`, store)).toBe(`see ${big}`)
  })
})

describe("config", () => {
  test("invalid config falls back to defaults with a warning", () => {
    const dir = mkdtempSync(join(tmpdir(), "zynk-"))
    const file = join(dir, "config.json")
    writeFileSync(file, JSON.stringify({ density: "huge" }))
    const loaded = loadConfig(file)
    expect(loaded.config.density).toBe("comfortable")
    expect(loaded.warnings[0]).toContain("density")
  })
})

describe("normalizeHermesEvent", () => {
  test("maps subagent frames to one sanitized activity event", () => {
    expect(
      normalizeHermesEvent("subagent.tool", {
        goal: "fix \u001b[31mtests",
        task_count: 1,
        task_index: 0,
        subagent_id: "sa-1",
        tool_name: "terminal",
      }),
    ).toEqual({
      type: "subagent.activity",
      subagentId: "sa-1",
      goal: "fix tests",
      running: true,
      toolName: "terminal",
    })
    expect(
      normalizeHermesEvent("subagent.complete", {
        goal: "g",
        task_count: 2,
        task_index: 1,
        status: "completed",
      }),
    ).toEqual({
      type: "subagent.activity",
      subagentId: "g#1",
      goal: "g",
      running: false,
      status: "completed",
    })
  })

  test("maps tool events and sanitizes previews", () => {
    expect(
      normalizeHermesEvent("tool.start", { tool_id: "a", name: "terminal", preview: "ls\u001b[31m -A" }),
    ).toMatchObject({ type: "tool.start", toolId: "a", preview: "ls -A" })
  })
  test("infers error status from failure fields", () => {
    expect(normalizeHermesEvent("message.complete", { text: "", error: "boom" })).toMatchObject({
      status: "error",
      error: "boom",
    })
  })
  test("unknown events return null rather than a guess", () => {
    expect(normalizeHermesEvent("hosted.room.whatever", {})).toBeNull()
  })
})

describe("locateHermes", () => {
  test("env overrides win", () => {
    // `launcher` is whatever `hermes` is on this machine's PATH, so it is checked for shape only.
    const { launcher, ...found } = locateHermes({ HERMES_ROOT: "/r", HERMES_PYTHON: "/p" })
    expect(found).toEqual({ root: "/r", python: "/p", source: "env" })
    expect(launcher === undefined || typeof launcher === "string").toBe(true)
  })

  test("runs the CLI through the launcher when present, else the module", () => {
    expect(hermesCommand({ root: "/r", python: "/p", source: "env", launcher: "/bin/hermes" })).toEqual([
      "/bin/hermes",
    ])
    expect(hermesCommand({ root: "/r", python: "/p", source: "env" })).toEqual([
      "/p",
      "-m",
      "hermes_cli.main",
    ])
  })
})

import { themes } from "../../src/design-system/themes"

describe("theme comfort", () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  }
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
    return (x! + 0.05) / (y! + 0.05)
  }
  for (const t of Object.values(themes)) {
    test(`${t.name}: readable body text without glare, hints still legible`, () => {
      const body = contrast(t.fg, t.bg)
      expect(body).toBeGreaterThan(9)
      if (t.appearance !== "light") expect(body).toBeLessThan(15)
      expect(contrast(t.muted, t.bg)).toBeGreaterThan(4.5)
      expect(contrast(t.subtle, t.bg)).toBeGreaterThan(2.4)
    })
  }
})

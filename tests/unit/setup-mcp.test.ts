import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { planMcpImport, readCodexServers, readHermesServers } from "../../src/features/setup/codex-mcp"
import { packSourceDir, type SetupContext } from "../../src/features/setup/context"
import { mcpStep } from "../../src/features/setup/mcp-step"
import { ConfigSchema } from "../../src/infrastructure/configuration/config"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const CONFIG_TOML = `
[mcp_servers.cloudflare-docs]
url = "https://docs.mcp.cloudflare.com/mcp"

[mcp_servers.perssua]
command = "/opt/homebrew/bin/npx"
args = ["-y", "@perssua/mcp"]

[mcp_servers.portfolio]
url = "https://example.test/api/mcp"
[mcp_servers.portfolio.http_headers]
Authorization = "Bearer secret"

[mcp_servers.turso]
command = "node"
enabled = false

[mcp_servers.node_repl]
command = "/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node_repl"

[mcp_servers.already]
url = "https://already.test/mcp/"

[plugins."figma@openai-curated"]
enabled = true

[plugins."pdf@openai-primary-runtime"]
enabled = true

[plugins."browser@openai-bundled"]
enabled = false
`

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "zynk-mcp-"))
  dirs.push(root)
  const codexHome = join(root, "codex")
  const hermesHome = join(root, "hermes")
  mkdirSync(join(codexHome, "plugins", "cache", "openai-curated", "figma", "abc"), { recursive: true })
  writeFileSync(join(codexHome, "config.toml"), CONFIG_TOML)
  writeFileSync(
    join(codexHome, "plugins", "cache", "openai-curated", "figma", "abc", ".mcp.json"),
    JSON.stringify({
      mcpServers: { figma: { type: "http", url: "https://mcp.figma.com/mcp", oauth_resource: "https://mcp.figma.com/mcp" } },
    }),
  )
  mkdirSync(hermesHome, { recursive: true })
  writeFileSync(
    join(hermesHome, "config.yaml"),
    "# comment\nmcp_servers:\n  github:\n    url: https://api.githubcopilot.com/mcp/\n  other:\n    url: https://already.test/mcp\n",
  )
  return { root, codexHome, hermesHome }
}

describe("codex mcp import", () => {
  test("reads config tables and the servers of enabled plugins only", () => {
    const { codexHome } = fixture()
    const names = readCodexServers(codexHome).map((s) => s.name)
    expect(names).toEqual(["cloudflare-docs", "perssua", "portfolio", "turso", "node_repl", "already", "figma"])
  })

  test("imports what is portable and says why the rest stays out", () => {
    const { codexHome, hermesHome } = fixture()
    const plan = planMcpImport(readCodexServers(codexHome), readHermesServers(hermesHome))
    expect(plan.add.map((s) => s.name)).toEqual(["cloudflare-docs", "perssua", "figma"])
    expect(plan.add.find((s) => s.name === "figma")?.oauth).toBe(true)
    const reasons = Object.fromEntries(plan.skipped.map((s) => [s.name, s.reason]))
    expect(reasons.portfolio).toContain("token")
    expect(reasons.turso).toBe("disabled in Codex")
    expect(reasons.node_repl).toBe("needs the Codex app")
    expect(reasons.already).toBe("already in Hermes")
  })

  test("the step writes each key through hermes config set and probes remote servers", async () => {
    const { codexHome, hermesHome } = fixture()
    const calls: string[][] = []
    const lines: string[] = []
    const ctx: SetupContext = {
      env: {},
      platform: "linux",
      hermesHome,
      codexHome,
      packSource: packSourceDir(),
      packTarget: join(hermesHome, "pack"),
      cwd: hermesHome,
      log: (line) => lines.push(line),
      capture: async (argv) => {
        calls.push(argv)
        const unauthorized = argv[1] === "mcp" && argv[3] === "figma"
        return { code: 0, stdout: unauthorized ? "HTTP 401" : "ok", stderr: "" }
      },
      attached: async () => 0,
    }
    expect((await mcpStep.check(ctx)).installed).toBe(false)
    await mcpStep.apply(ctx)
    const sets = calls.filter((c) => c[1] === "config").map((c) => `${c[3]}=${c[4]}`)
    expect(sets).toContain("mcp_servers.cloudflare-docs.url=https://docs.mcp.cloudflare.com/mcp")
    expect(sets).toContain('mcp_servers.perssua.args=["-y","@perssua/mcp"]')
    expect(sets).toContain("mcp_servers.figma.auth=oauth")
    expect(sets.some((s) => s.startsWith("mcp_servers.cloudflare-docs.auth"))).toBe(false)
    expect(lines.some((l) => l.includes("hermes mcp login figma"))).toBe(true)
  })

  test("a machine without Codex has nothing to import", async () => {
    const { root } = fixture()
    const ctx = { codexHome: join(root, "missing"), hermesHome: root } as SetupContext
    expect(await mcpStep.check(ctx)).toMatchObject({ installed: true })
  })
})

describe("approvals config", () => {
  test("asks by default and accepts yolo", () => {
    expect(ConfigSchema.parse({}).approvals).toBe("ask")
    expect(ConfigSchema.parse({ approvals: "yolo" }).approvals).toBe("yolo")
    expect(ConfigSchema.safeParse({ approvals: "always" }).success).toBe(false)
  })
})

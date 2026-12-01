import { existsSync } from "node:fs"
import { join } from "node:path"
import { type CodexServer, planMcpImport, readCodexServers, readHermesServers } from "./codex-mcp"
import type { SetupContext } from "./context"
import { mustSucceed, type SetupStep, type StepState } from "./step"

/** `hermes mcp test` opens a connection; a dead server must not hang setup. */
const PROBE_TIMEOUT_MS = 40_000
const NEEDS_LOGIN = /\b401\b|unauthori[sz]ed|oauth/i

const plan = (ctx: SetupContext) =>
  planMcpImport(readCodexServers(ctx.codexHome), readHermesServers(ctx.hermesHome))

/** `hermes config set` edits one key of `config.yaml` and keeps its comments, unlike `hermes mcp add`, which asks questions. */
const setKey = (ctx: SetupContext, name: string, key: string, value: string) =>
  mustSucceed(ctx, ["hermes", "config", "set", `mcp_servers.${name}.${key}`, value], `setting ${name}.${key}`)

async function writeServer(ctx: SetupContext, server: CodexServer): Promise<void> {
  if (server.url) await setKey(ctx, server.name, "url", server.url)
  if (server.command) await setKey(ctx, server.name, "command", server.command)
  if (server.args.length) await setKey(ctx, server.name, "args", JSON.stringify(server.args))
  for (const [key, value] of Object.entries(server.env)) await setKey(ctx, server.name, `env.${key}`, value)
}

/** A remote server that answers 401 needs `auth: oauth`; the user then logs in once in the browser. */
async function needsLogin(ctx: SetupContext, server: CodexServer): Promise<boolean> {
  if (!server.url) return false
  if (!server.oauth) {
    const probe = await ctx.capture(["hermes", "mcp", "test", server.name], { timeoutMs: PROBE_TIMEOUT_MS })
    if (!NEEDS_LOGIN.test(`${probe.stdout}\n${probe.stderr}`)) return false
  }
  await setKey(ctx, server.name, "auth", "oauth")
  return true
}

/**
 * Brings the MCP servers Codex uses (its own tables and those of its enabled plugins) into Hermes, so
 * Zynk reaches the same tools. Servers that need the Codex app or carry a token are listed, not copied.
 */
export const mcpStep: SetupStep = {
  id: "mcp",
  title: "MCP servers from Codex",
  recommended: false,
  async check(ctx): Promise<StepState> {
    if (!existsSync(join(ctx.codexHome, "config.toml")))
      return { installed: true, detail: `no Codex config in ${ctx.codexHome}` }
    const { add, skipped } = plan(ctx)
    if (add.length === 0)
      return { installed: true, detail: `nothing left to import (${skipped.length} skipped or already there)` }
    return { installed: false, detail: `${add.length} to import: ${add.map((s) => s.name).join(", ")}` }
  },
  async apply(ctx) {
    const { add, skipped } = plan(ctx)
    const login: string[] = []
    for (const server of add) {
      await writeServer(ctx, server)
      if (await needsLogin(ctx, server)) login.push(server.name)
      ctx.log(`Added ${server.name} (${server.url ?? server.command}) from ${server.origin}`)
    }
    for (const { name, reason } of skipped.filter((s) => s.reason !== "already in Hermes"))
      ctx.log(`Skipped ${name}: ${reason}`)
    for (const name of login) ctx.log(`Log in once in the browser: hermes mcp login ${name}`)
  },
}

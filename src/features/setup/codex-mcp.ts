import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** An MCP server Codex has configured, from its `config.toml` or from an enabled plugin's `.mcp.json`. */
export interface CodexServer {
  name: string
  /** `config.toml` or `plugin <name>@<marketplace>`. */
  origin: string
  url?: string
  command?: string
  args: string[]
  env: Record<string, string>
  enabled: boolean
  /** The plugin declared an OAuth resource, so the server needs a browser login. */
  oauth: boolean
  /** Runs inside the Codex or ChatGPT app and cannot start without it. */
  appBound: boolean
  /** Carries a token or key that must not be copied into Hermes' config as plain text. */
  hasCredentials: boolean
}

/** Servers Hermes already has, by name and by endpoint. */
export interface HermesServers {
  names: ReadonlySet<string>
  urls: ReadonlySet<string>
}

export interface McpPlan {
  add: CodexServer[]
  skipped: { name: string; reason: string }[]
}

type Raw = Record<string, unknown>

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const asStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []
const asStringMap = (value: unknown): Record<string, string> =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string"))
    : {}

const CREDENTIAL_KEY = /token|secret|password|api[_-]?key|auth/i
const SAFE_NAME = /^[A-Za-z0-9_-]+$/

function toServer(name: string, origin: string, raw: Raw): CodexServer {
  const env = asStringMap(raw.env)
  const headers = { ...asStringMap(raw.http_headers), ...asStringMap(raw.headers) }
  const command = typeof raw.command === "string" ? raw.command : undefined
  const cwd = typeof raw.cwd === "string" ? raw.cwd : ""
  const envVars = asStrings(raw.env_vars)
  return {
    name,
    origin,
    url: typeof raw.url === "string" ? raw.url : undefined,
    command,
    args: asStrings(raw.args),
    env,
    enabled: raw.enabled !== false,
    oauth: typeof raw.oauth_resource === "string",
    appBound:
      /\.app\/Contents\//.test(`${command ?? ""} ${cwd}`) || envVars.some((v) => v.startsWith("BROWSER_USE_")),
    hasCredentials:
      Object.keys(headers).length > 0 ||
      typeof raw.bearer_token_env_var === "string" ||
      Object.keys(env).some((key) => CREDENTIAL_KEY.test(key)),
  }
}

/** The MCP file of the newest cached version of a plugin, when the plugin ships one. */
function pluginMcpFile(codexHome: string, plugin: string, marketplace: string): string | undefined {
  const root = join(codexHome, "plugins", "cache", marketplace, plugin)
  if (!existsSync(root)) return undefined
  const versions = readdirSync(root).sort()
  for (const version of versions.reverse()) {
    const file = join(root, version, ".mcp.json")
    if (existsSync(file)) return file
  }
  return undefined
}

/**
 * Every MCP server Codex would start: the `[mcp_servers.*]` tables plus the servers of each enabled
 * plugin. A table in `config.toml` wins over a plugin server of the same name.
 */
export function readCodexServers(codexHome: string): CodexServer[] {
  const configFile = join(codexHome, "config.toml")
  if (!existsSync(configFile)) return []
  let config: Raw
  try {
    const parsed: unknown = Bun.TOML.parse(readFileSync(configFile, "utf8"))
    config = isRecord(parsed) ? parsed : {}
  } catch {
    return []
  }
  const servers = new Map<string, CodexServer>()
  const tables = isRecord(config.mcp_servers) ? config.mcp_servers : {}
  for (const [name, raw] of Object.entries(tables))
    if (isRecord(raw)) servers.set(name, toServer(name, "config.toml", raw))

  const plugins = isRecord(config.plugins) ? config.plugins : {}
  for (const [key, setting] of Object.entries(plugins)) {
    const [plugin, marketplace] = key.split("@")
    if (!plugin || !marketplace || !isRecord(setting) || setting.enabled !== true) continue
    const file = pluginMcpFile(codexHome, plugin, marketplace)
    if (!file) continue
    try {
      const doc: unknown = JSON.parse(readFileSync(file, "utf8"))
      const entries = isRecord(doc) && isRecord(doc.mcpServers) ? doc.mcpServers : {}
      for (const [name, raw] of Object.entries(entries))
        if (isRecord(raw) && !servers.has(name)) servers.set(name, toServer(name, `plugin ${key}`, raw))
    } catch {
      // A plugin with a broken MCP file is skipped; the rest still import.
    }
  }
  return [...servers.values()]
}

const endpoint = (url: string) => url.replace(/[?#].*$/, "").replace(/\/+$/, "")

/** The servers in Hermes' `config.yaml`. */
export function readHermesServers(hermesHome: string): HermesServers {
  const names = new Set<string>()
  const urls = new Set<string>()
  const file = join(hermesHome, "config.yaml")
  if (!existsSync(file)) return { names, urls }
  try {
    const doc: unknown = Bun.YAML.parse(readFileSync(file, "utf8"))
    const servers = isRecord(doc) && isRecord(doc.mcp_servers) ? doc.mcp_servers : {}
    for (const [name, raw] of Object.entries(servers)) {
      names.add(name)
      if (isRecord(raw) && typeof raw.url === "string") urls.add(endpoint(raw.url))
    }
  } catch {
    // An unreadable config means nothing is known to be present; the import then asks Hermes itself.
  }
  return { names, urls }
}

/** Which Codex servers to bring into Hermes, and why each of the others stays out. */
export function planMcpImport(servers: readonly CodexServer[], hermes: HermesServers): McpPlan {
  const plan: McpPlan = { add: [], skipped: [] }
  const skip = (server: CodexServer, reason: string) => plan.skipped.push({ name: server.name, reason })
  for (const server of servers) {
    if (hermes.names.has(server.name) || (server.url && hermes.urls.has(endpoint(server.url))))
      skip(server, "already in Hermes")
    else if (!server.enabled) skip(server, "disabled in Codex")
    else if (server.appBound) skip(server, "needs the Codex app")
    else if (server.hasCredentials) skip(server, "carries a token; add it by hand with hermes mcp add")
    else if (!SAFE_NAME.test(server.name)) skip(server, "name not usable as a config key")
    else if (!server.url && !server.command) skip(server, "no url or command")
    else plan.add.push(server)
  }
  return plan
}

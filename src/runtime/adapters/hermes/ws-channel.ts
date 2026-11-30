/**
 * Attach to the profile's running Hermes gateway over WebSocket, the way the stock TUI and Desktop
 * do since the standalone stdio server stopped being a product surface. `hermes gateway attach`
 * mints a single-use ticket (valid 30 s) and starts the gateway when none runs; the socket carries
 * one JSON-RPC 2.0 object per text frame.
 */
import type { LineChannel } from "./json-rpc-peer"

export const GATEWAY_SUBPROTOCOL = "hermes-gateway-v1"
/** `hermes gateway attach` gives up on its own after this; Zynk kills it a little later. */
const ATTACH_TIMEOUT_SECONDS = 30
const ATTACH_KILL_AFTER_MS = 40_000
/** stderr prefix of a verdict no retry can fix (missing dependencies). */
const TERMINAL_VERDICT = "gateway unavailable:"

export interface GatewayGrant {
  url: string
  protocols: string[]
  pid?: number
}

export class AttachError extends Error {
  constructor(
    message: string,
    readonly terminal: boolean,
  ) {
    super(message)
    this.name = "AttachError"
  }
}

export interface GatewayChannel {
  channel: LineChannel
  kill: () => void
  exited: Promise<number>
  /** The gateway's process id when known (a stdio child, or the attached daemon). */
  pid?: number
}

/**
 * Runs `hermes gateway attach --json`. `start` launches the gateway when none is running;
 * `recover` replaces one that is not ready. Secrets: the grant holds a ticket, never log it.
 */
export async function attachGateway(
  hermes: string[],
  {
    start = false,
    recover = false,
    env,
  }: { start?: boolean; recover?: boolean; env?: Record<string, string | undefined> } = {},
): Promise<GatewayGrant> {
  const args = [...hermes, "gateway", "attach", "--json", "--timeout", String(ATTACH_TIMEOUT_SECONDS)]
  if (recover) args.push("--recover")
  else if (start) args.push("--start")
  const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe", stdin: "ignore", env: env ?? process.env })
  const killer = setTimeout(() => proc.kill(), ATTACH_KILL_AFTER_MS)
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]).finally(() => clearTimeout(killer))
  if (code !== 0) {
    const verdict = stderr
      .split("\n")
      .filter((l) => l.startsWith("gateway "))
      .join(" ")
      .trim()
    throw new AttachError(
      verdict || `hermes gateway attach exited with code ${code}`,
      stderr.includes(TERMINAL_VERDICT),
    )
  }
  const line = stdout.trim().split("\n").pop() ?? ""
  let grant: { url?: unknown; protocols?: unknown; endpoint?: { pid?: unknown } }
  try {
    grant = JSON.parse(line)
  } catch {
    throw new AttachError("hermes gateway attach printed no grant", false)
  }
  if (typeof grant.url !== "string" || !Array.isArray(grant.protocols))
    throw new AttachError("hermes gateway attach returned an incomplete grant", false)
  return {
    url: grant.url,
    protocols: grant.protocols.map(String),
    pid: typeof grant.endpoint?.pid === "number" ? grant.endpoint.pid : await gatewayPid(env ?? process.env),
  }
}

/**
 * The attached gateway's pid, for the sidebar's process tree: the grant does not carry it, but the
 * gateway records itself in `$HERMES_HOME/gateway.pid` (`{"pid", "kind": "hermes-gateway", ...}`).
 * Only a live process recorded as a gateway counts; anything else is treated as unknown.
 */
export async function gatewayPid(env: Record<string, string | undefined>): Promise<number | undefined> {
  const home = env.HERMES_HOME || `${env.HOME ?? ""}/.hermes`
  try {
    const record = (await Bun.file(`${home}/gateway.pid`).json()) as { pid?: unknown; kind?: unknown }
    if (typeof record.pid !== "number" || record.kind !== "hermes-gateway") return undefined
    process.kill(record.pid, 0)
    return record.pid
  } catch {
    return undefined
  }
}

/** Opens the socket and exposes it as the line channel `JsonRpcPeer` reads: one frame, one message. */
export function openGatewaySocket(grant: GatewayGrant): GatewayChannel {
  const ws = new WebSocket(grant.url, grant.protocols)
  const queue: string[] = []
  let wake: (() => void) | undefined
  let closed = false
  let resolveExit: (code: number) => void = () => {}
  const exited = new Promise<number>((resolve) => (resolveExit = resolve))
  const outbox: string[] = []

  ws.onopen = () => {
    if (ws.protocol !== GATEWAY_SUBPROTOCOL) {
      ws.close(1002, "unexpected subprotocol")
      return
    }
    for (const frame of outbox.splice(0)) ws.send(frame)
  }
  ws.onmessage = (event) => {
    queue.push(
      typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data as ArrayBuffer),
    )
    wake?.()
  }
  ws.onclose = (event) => {
    closed = true
    wake?.()
    resolveExit(event.code)
  }
  ws.onerror = () => {}

  async function* lines(): AsyncIterable<string> {
    while (true) {
      while (queue.length) yield queue.shift()!
      if (closed) return
      await new Promise<void>((resolve) => (wake = resolve))
      wake = undefined
    }
  }

  return {
    channel: {
      write: (frame) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(frame)
        else if (ws.readyState === WebSocket.CONNECTING) outbox.push(frame)
      },
      lines: lines(),
    },
    kill: () => ws.close(1000, "client closed"),
    exited,
    pid: grant.pid,
  }
}

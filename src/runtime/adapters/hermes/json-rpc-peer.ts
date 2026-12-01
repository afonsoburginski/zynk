/**
 * Newline-delimited, bidirectional JSON-RPC 2.0 peer.
 * Client→server calls use integer ids; server→client requests use string ids (`srq-…` in Hermes),
 * so the two id spaces never collide.
 */

export interface LineChannel {
  write(line: string): void
  lines: AsyncIterable<string>
}

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message)
    this.name = "RpcError"
  }
}

/** A call the peer never answered, as opposed to one it answered with an error. */
export class RpcTimeoutError extends RpcError {
  constructor(method: string, limitMs: number) {
    super(-32000, `${method} timed out after ${limitMs}ms`)
    this.name = "RpcTimeoutError"
  }
}

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | undefined
}

export type NotificationHandler = (method: string, params: unknown) => void
export type RequestHandler = (method: string, params: unknown) => Promise<unknown>

export interface PeerOptions {
  defaultTimeoutMs?: number
  onProtocolError?: (line: string, reason: string) => void
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export class JsonRpcPeer {
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private notificationHandler: NotificationHandler = () => {}
  private requestHandler: RequestHandler = async (method) => {
    throw new RpcError(-32601, `No handler for ${method}`)
  }
  private closed = false

  constructor(
    private readonly channel: LineChannel,
    private readonly options: PeerOptions = {},
  ) {}

  onNotification(handler: NotificationHandler): void {
    this.notificationHandler = handler
  }

  onRequest(handler: RequestHandler): void {
    this.requestHandler = handler
  }

  /** Reads until the channel ends. Never awaits handlers inline, so replies can't deadlock the reader. */
  async run(): Promise<void> {
    for await (const line of this.channel.lines) {
      if (line.trim()) this.handleLine(line)
    }
    this.close(new Error("Channel closed"))
  }

  call<T = unknown>(method: string, params: unknown = {}, timeoutMs?: number): Promise<T> {
    if (this.closed) return Promise.reject(new Error("Peer is closed"))
    const id = this.nextId++
    const limit = timeoutMs ?? this.options.defaultTimeoutMs
    return new Promise<T>((resolve, reject) => {
      const timer = limit
        ? setTimeout(() => {
            this.pending.delete(id)
            reject(new RpcTimeoutError(method, limit))
          }, limit)
        : undefined
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.channel.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
    })
  }

  close(reason: Error): void {
    if (this.closed) return
    this.closed = true
    for (const [id, entry] of this.pending) {
      if (entry.timer) clearTimeout(entry.timer)
      entry.reject(reason)
      this.pending.delete(id)
    }
  }

  get pendingCount(): number {
    return this.pending.size
  }

  private handleLine(line: string): void {
    let frame: unknown
    try {
      frame = JSON.parse(line)
    } catch {
      this.options.onProtocolError?.(line, "invalid JSON")
      return
    }
    if (!isObject(frame)) {
      this.options.onProtocolError?.(line, "frame is not an object")
      return
    }

    const { id, method } = frame
    if (typeof method === "string") {
      if (id === undefined || id === null) {
        this.notificationHandler(method, frame.params)
      } else {
        void this.answer(id as string | number, method, frame.params)
      }
      return
    }

    if (typeof id === "number" && this.pending.has(id)) {
      const entry = this.pending.get(id)!
      this.pending.delete(id)
      if (entry.timer) clearTimeout(entry.timer)
      if (isObject(frame.error)) {
        const err = frame.error
        entry.reject(new RpcError(Number(err.code ?? -32000), String(err.message ?? "RPC error"), err.data))
      } else {
        entry.resolve(frame.result)
      }
      return
    }

    this.options.onProtocolError?.(line, "unmatched response")
  }

  private async answer(id: string | number, method: string, params: unknown): Promise<void> {
    try {
      const result = await this.requestHandler(method, params)
      if (!this.closed) this.channel.write(JSON.stringify({ jsonrpc: "2.0", id, result }))
    } catch (error) {
      const rpc = error instanceof RpcError ? error : new RpcError(-32603, String(error))
      if (!this.closed) {
        this.channel.write(
          JSON.stringify({ jsonrpc: "2.0", id, error: { code: rpc.code, message: rpc.message } }),
        )
      }
    }
  }
}

/** Splits a byte stream into lines. */
export async function* readLines(stream: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder()
  let buffer = ""
  const reader = stream.getReader()
  while (true) {
    const { value: chunk, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(chunk, { stream: true })
    let index: number
    while ((index = buffer.indexOf("\n")) >= 0) {
      yield buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
    }
  }
  buffer += decoder.decode()
  if (buffer) yield buffer
}

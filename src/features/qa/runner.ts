import { createWriteStream, mkdirSync } from "node:fs"
import { join } from "node:path"
import { evidenceRoot } from "../../infrastructure/configuration/paths"
import { OWN_PROCESS_GROUP, bindGroupToExit } from "../../infrastructure/process/process-group"
import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import type { QaGate } from "./detect"

export type GateStatus = "pending" | "running" | "passed" | "failed" | "skipped" | "cancelled"

export interface GateResult {
  gate: QaGate
  status: GateStatus
  durationS?: number
  exitCode?: number
  /** Last lines of output, sanitised, for the inspector. Full output lives in `logPath`. */
  tail: string[]
  logPath?: string
  startedAt?: number
}

export interface QaRun {
  id: string
  evidenceDir: string
  results: GateResult[]
  done: boolean
}

const TAIL_LINES = 60
const GATE_TIMEOUT_MS = 10 * 60 * 1000

/**
 * Runs gates one after another (sequential keeps small machines responsive) and writes each gate's
 * full output to the evidence directory, which lives in Zynk's state folder, never in the repository.
 * A gate passes only on exit code 0.
 */
export async function runQa(
  root: string,
  gates: QaGate[],
  onUpdate: (run: QaRun) => void,
  options: { includeOptional?: boolean; signal?: AbortSignal; evidenceBase?: string } = {},
): Promise<QaRun> {
  const id = new Date().toISOString().replace(/[:.]/g, "-")
  const evidenceDir = join(options.evidenceBase ?? evidenceRoot(root), id)
  mkdirSync(evidenceDir, { recursive: true })
  const run: QaRun = {
    id,
    evidenceDir,
    done: false,
    results: gates.map((gate) => ({
      gate,
      status: gate.optional && !options.includeOptional ? "skipped" : "pending",
      tail: [],
    })),
  }
  const emit = () => onUpdate({ ...run, results: run.results.map((r) => ({ ...r, tail: [...r.tail] })) })
  emit()

  for (const result of run.results) {
    if (result.status === "skipped") continue
    if (options.signal?.aborted) {
      result.status = "cancelled"
      continue
    }
    const logPath = join(evidenceDir, `${result.gate.id.replace(/[^a-z0-9_-]/gi, "_")}.log`)
    const log = createWriteStream(logPath)
    log.write(`$ ${result.gate.command.join(" ")}\n# cwd ${result.gate.cwd}\n\n`)
    result.status = "running"
    result.logPath = logPath
    result.startedAt = Date.now()
    emit()

    const argv = result.gate.shell ? ["sh", "-c", result.gate.command[0]!] : result.gate.command
    const proc = Bun.spawn(argv, {
      cwd: result.gate.cwd,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, FORCE_COLOR: "0", CI: "1" },
      ...OWN_PROCESS_GROUP,
    })
    const group = bindGroupToExit(proc.pid)
    const timer = setTimeout(group.stop, GATE_TIMEOUT_MS)
    const onAbort = group.stop
    options.signal?.addEventListener("abort", onAbort, { once: true })

    const pump = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder()
      let pending = ""
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        log.write(chunk)
        pending += chunk
        const lines = pending.split("\n")
        pending = lines.pop() ?? ""
        for (const line of lines) result.tail.push(sanitizeTerminalText(line))
        if (result.tail.length > TAIL_LINES) result.tail.splice(0, result.tail.length - TAIL_LINES)
        emit()
      }
      if (pending) result.tail.push(sanitizeTerminalText(pending))
    }
    await Promise.all([pump(proc.stdout), pump(proc.stderr)])
    const code = await proc.exited
    clearTimeout(timer)
    group.release()
    options.signal?.removeEventListener("abort", onAbort)
    // The log is evidence: it is complete on disk before the gate reports a result.
    await new Promise<void>((resolve) => log.end(resolve))
    result.exitCode = code
    result.durationS = (Date.now() - result.startedAt) / 1000
    result.status = options.signal?.aborted ? "cancelled" : code === 0 ? "passed" : "failed"
    emit()
  }

  run.done = true
  emit()
  return run
}

/** Prompt handed to the agent for a fix: failing gates with bounded, sanitised log excerpts. */
export function fixPrompt(run: QaRun): string {
  const failed = run.results.filter((r) => r.status === "failed")
  const parts = failed.map(
    (r) =>
      `### ${r.gate.name} (\`${r.gate.command.join(" ")}\`, exit ${r.exitCode})\nFull log: ${r.logPath}\n\`\`\`\n${r.tail.slice(-40).join("\n")}\n\`\`\``,
  )
  return [
    `These QA gates failed in this repository. Find the root cause, fix it with minimal changes, and rerun only the failing commands to confirm. Do not weaken or skip checks.`,
    ...parts,
  ].join("\n\n")
}

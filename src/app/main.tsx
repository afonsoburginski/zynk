#!/usr/bin/env bun
import { parseArgs } from "node:util"
import { ExitCode, runHeadless, type ApprovalPolicy, type OutputFormat } from "../headless/run"
import { HermesRuntime } from "../runtime/adapters/hermes/adapter"
import { createFileLogger } from "../infrastructure/logging/logger"

const VERSION = "0.1.0"

const HELP = `zynk ${VERSION} — agentic terminal for Hermes Agent

Usage
  zynk                            Start the interactive TUI
  zynk -p "prompt"                Run one turn headlessly and exit
  zynk --resume <id>              Resume a stored session

Options
  -p, --print <prompt>            Headless prompt (use "-" to read stdin)
      --output <text|json|jsonl>  Headless output format (default: text)
      --approvals <deny|once>     Headless approval policy (default: deny)
      --timeout <seconds>         Headless turn limit (default: 600)
      --resume <id>               Session id to resume
      --cwd <dir>                 Working directory for the session
  -v, --version                   Print version
  -h, --help                      Show this help

Exit codes: 0 ok · 1 turn error · 2 usage · 3 runtime unavailable · 4 interrupted · 5 timeout`

async function main(): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({
      args: Bun.argv.slice(2),
      options: {
        print: { type: "string", short: "p" },
        output: { type: "string", default: "text" },
        approvals: { type: "string", default: "deny" },
        timeout: { type: "string", default: "600" },
        resume: { type: "string" },
        cwd: { type: "string" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: false,
    })
  } catch (error) {
    process.stderr.write(`zynk: ${(error as Error).message}\n\n${HELP}\n`)
    return ExitCode.usage
  }
  const { values } = parsed
  if (values.help) {
    process.stdout.write(HELP + "\n")
    return ExitCode.ok
  }
  if (values.version) {
    process.stdout.write(`zynk ${VERSION}\n`)
    return ExitCode.ok
  }

  const cwd = values.cwd ?? process.cwd()
  const logger = createFileLogger()
  const runtime = new HermesRuntime({ cwd, log: logger.write })

  if (values.print !== undefined) {
    const format = values.output as OutputFormat
    const approvals = values.approvals as ApprovalPolicy
    if (!["text", "json", "jsonl"].includes(format) || !["deny", "once"].includes(approvals)) {
      process.stderr.write(`zynk: invalid --output or --approvals value\n`)
      return ExitCode.usage
    }
    const prompt = values.print === "-" ? await Bun.stdin.text() : values.print
    if (!prompt.trim()) {
      process.stderr.write("zynk: empty prompt\n")
      return ExitCode.usage
    }
    const result = await runHeadless(runtime, {
      prompt,
      format,
      cwd,
      resume: values.resume,
      approvals,
      timeoutMs: Math.max(1, Number(values.timeout) || 600) * 1000,
    })
    return result.exitCode
  }

  const { startTui } = await import("../tui/start")
  return startTui({ runtime, cwd, resume: values.resume, logger, version: VERSION })
}

main().then(
  (code) => process.exit(code),
  (error) => {
    process.stderr.write(`zynk: ${error instanceof Error ? error.stack : String(error)}\n`)
    process.exit(1)
  },
)

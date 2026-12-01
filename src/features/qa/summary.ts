import { homedir } from "node:os"
import type { QaRun } from "./runner"

export interface QaSummary {
  level: "success" | "warn" | "error"
  text: string
}

/**
 * The one-line verdict for a finished run. Success needs every non-skipped gate to pass: a run cut
 * short by cancel leaves gates "cancelled", and those must never read as passed.
 */
export function summarizeQaRun(run: Pick<QaRun, "results" | "evidenceDir">): QaSummary {
  const ran = run.results.filter((r) => r.status !== "skipped")
  const passed = ran.filter((r) => r.status === "passed").length
  const failed = ran.filter((r) => r.status === "failed").map((r) => r.gate.name)
  const cancelled = ran.some((r) => r.status === "cancelled")

  if (cancelled) {
    const failures = failed.length ? `${failed.join(", ")} failed · ` : ""
    return {
      level: failed.length ? "error" : "warn",
      text: `QA cancelled · ${failures}${passed}/${ran.length} passed`,
    }
  }
  if (failed.length)
    return {
      level: "error",
      text: `QA: ${failed.join(", ")} failed · ${passed}/${ran.length} passed · /qa to inspect`,
    }
  if (!ran.length) return { level: "warn", text: "QA: no gates ran" }
  if (passed === ran.length)
    return {
      level: "success",
      text: `QA: all ${ran.length} gates passed · evidence in ${run.evidenceDir.replace(homedir(), "~")}`,
    }
  return { level: "warn", text: `QA incomplete · ${passed}/${ran.length} passed` }
}

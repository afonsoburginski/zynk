import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import type { GraphEdge, GraphNode, NodeStatus } from "../graph/layout"
import { exec, execOk } from "./exec"

export interface Check {
  name: string
  status: string
  conclusion?: string
}

export interface PullSummary {
  number: number
  title: string
  author: string
  branch: string
  isDraft: boolean
  reviewDecision?: string
  updatedAt: string
  checks: Check[]
}

export interface PullDetail extends PullSummary {
  body: string
  state: string
  mergeable?: string
  baseRefName: string
  additions: number
  deletions: number
  changedFiles: number
  commits: { oid: string; headline: string }[]
  url: string
}

export interface Step {
  number: number
  name: string
  status: string
  conclusion?: string
}

export interface Job {
  id: number
  name: string
  status: string
  conclusion?: string
  startedAt?: string
  completedAt?: string
  steps: Step[]
}

export interface RunSummary {
  id: number
  title: string
  workflow: string
  workflowId?: number
  branch: string
  event: string
  status: string
  conclusion?: string
  createdAt: string
}

export interface RunDetail extends RunSummary {
  jobs: Job[]
  url: string
  headSha: string
}

export async function ghAvailable(cwd: string): Promise<string | null> {
  if (!Bun.which("gh")) return "GitHub CLI (gh) is not installed."
  const r = await exec(["gh", "auth", "status"], cwd)
  return r.code === 0 ? null : "gh is not authenticated. Run `gh auth login` in a terminal."
}

const json = async <T>(argv: string[], cwd: string): Promise<T> =>
  JSON.parse(await execOk(argv, cwd, 45_000)) as T

const checksOf = (rollup: any[] | undefined): Check[] =>
  (rollup ?? []).map((c) => ({
    name: sanitizeTerminalText(String(c.name ?? c.context ?? "check")),
    status: String(c.status ?? c.state ?? "").toLowerCase(),
    conclusion: c.conclusion
      ? String(c.conclusion).toLowerCase()
      : c.state
        ? String(c.state).toLowerCase()
        : undefined,
  }))

export async function listPulls(cwd: string): Promise<PullSummary[]> {
  const rows = await json<any[]>(
    [
      "gh",
      "pr",
      "list",
      "--limit",
      "30",
      "--json",
      "number,title,author,headRefName,isDraft,reviewDecision,updatedAt,statusCheckRollup",
    ],
    cwd,
  )
  return rows.map((p) => ({
    number: p.number,
    title: sanitizeTerminalText(p.title),
    author: sanitizeTerminalText(p.author?.login ?? ""),
    branch: sanitizeTerminalText(p.headRefName ?? ""),
    isDraft: !!p.isDraft,
    reviewDecision: p.reviewDecision || undefined,
    updatedAt: p.updatedAt,
    checks: checksOf(p.statusCheckRollup),
  }))
}

export async function pullDetail(cwd: string, n: number): Promise<PullDetail> {
  const p = await json<any>(
    [
      "gh",
      "pr",
      "view",
      String(n),
      "--json",
      "number,title,body,author,state,isDraft,mergeable,reviewDecision,headRefName,baseRefName,additions,deletions,changedFiles,commits,statusCheckRollup,updatedAt,url",
    ],
    cwd,
  )
  return {
    number: p.number,
    title: sanitizeTerminalText(p.title),
    author: sanitizeTerminalText(p.author?.login ?? ""),
    branch: sanitizeTerminalText(p.headRefName ?? ""),
    isDraft: !!p.isDraft,
    reviewDecision: p.reviewDecision || undefined,
    updatedAt: p.updatedAt,
    checks: checksOf(p.statusCheckRollup),
    body: sanitizeTerminalText(p.body ?? ""),
    state: p.state,
    mergeable: p.mergeable,
    baseRefName: sanitizeTerminalText(p.baseRefName ?? ""),
    additions: p.additions,
    deletions: p.deletions,
    changedFiles: p.changedFiles,
    commits: (p.commits ?? []).map((c: any) => ({
      oid: String(c.oid).slice(0, 7),
      headline: sanitizeTerminalText(c.messageHeadline ?? ""),
    })),
    url: p.url,
  }
}

export async function listRuns(cwd: string): Promise<RunSummary[]> {
  const rows = await json<any[]>(
    [
      "gh",
      "run",
      "list",
      "--limit",
      "30",
      "--json",
      "databaseId,displayTitle,workflowName,workflowDatabaseId,headBranch,event,status,conclusion,createdAt",
    ],
    cwd,
  )
  return rows.map((r) => ({
    id: r.databaseId,
    title: sanitizeTerminalText(r.displayTitle),
    workflow: sanitizeTerminalText(r.workflowName ?? ""),
    workflowId: r.workflowDatabaseId,
    branch: sanitizeTerminalText(r.headBranch ?? ""),
    event: r.event,
    status: r.status,
    conclusion: r.conclusion || undefined,
    createdAt: r.createdAt,
  }))
}

export async function runDetail(cwd: string, id: number): Promise<RunDetail> {
  const r = await json<any>(
    [
      "gh",
      "run",
      "view",
      String(id),
      "--json",
      "databaseId,displayTitle,workflowName,workflowDatabaseId,headBranch,headSha,event,status,conclusion,createdAt,url,jobs",
    ],
    cwd,
  )
  return {
    id: r.databaseId,
    title: sanitizeTerminalText(r.displayTitle),
    workflow: sanitizeTerminalText(r.workflowName ?? ""),
    workflowId: r.workflowDatabaseId,
    branch: sanitizeTerminalText(r.headBranch ?? ""),
    headSha: r.headSha,
    event: r.event,
    status: r.status,
    conclusion: r.conclusion || undefined,
    createdAt: r.createdAt,
    url: r.url,
    jobs: (r.jobs ?? []).map((j: any) => ({
      id: j.databaseId,
      name: sanitizeTerminalText(j.name ?? ""),
      status: j.status,
      conclusion: j.conclusion || undefined,
      startedAt: j.startedAt,
      completedAt: j.completedAt,
      steps: (j.steps ?? []).map((s: any) => ({
        number: s.number,
        name: sanitizeTerminalText(s.name ?? ""),
        status: s.status,
        conclusion: s.conclusion || undefined,
      })),
    })),
  }
}

const LOG_LINES = 600

/** Log of the failed steps only (`gh run view --log-failed`), last lines, sanitised. */
export async function failedLog(cwd: string, id: number): Promise<string[]> {
  const r = await exec(["gh", "run", "view", String(id), "--log-failed"], cwd, 90_000)
  if (r.code !== 0) throw new Error(sanitizeTerminalText(r.stderr).trim() || `gh exited ${r.code}`)
  // Each line is "job\tstep\ttimestamp message"; keep step and message.
  const lines = r.stdout.split("\n").map((l) => {
    const [, step, rest] = l.split("\t")
    return sanitizeTerminalText(rest !== undefined ? `${step}  ${rest.replace(/^\S+Z /, "")}` : l)
  })
  return lines.slice(-LOG_LINES)
}

export const rerunFailed = (cwd: string, id: number) =>
  execOk(["gh", "run", "rerun", String(id), "--failed"], cwd)
export const cancelRun = (cwd: string, id: number) => execOk(["gh", "run", "cancel", String(id)], cwd)
export const createPull = (cwd: string) => execOk(["gh", "pr", "create", "--fill"], cwd, 60_000)
export const openInBrowser = (cwd: string, kind: "pr" | "run", id: number) =>
  execOk(["gh", kind, "view", String(id), "--web"], cwd)

/** Job dependencies from the workflow file's `needs`, mapped to the run's job names. */
export async function jobNeeds(cwd: string, workflowId: number | undefined): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (!workflowId) return out
  const r = await exec(
    ["gh", "api", `repos/{owner}/{repo}/actions/workflows/${workflowId}`, "--jq", ".path"],
    cwd,
  )
  const path = r.stdout.trim()
  if (r.code !== 0 || !path || path.includes("..")) return out
  const file = Bun.file(`${cwd}/${path}`)
  if (!(await file.exists())) return out
  try {
    const doc = Bun.YAML.parse(await file.text()) as {
      jobs?: Record<string, { name?: string; needs?: string | string[] }>
    }
    const nameOf = (id: string) => sanitizeTerminalText(doc.jobs?.[id]?.name ?? id)
    for (const [id, job] of Object.entries(doc.jobs ?? {})) {
      const needs = job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs]
      out.set(nameOf(id), needs.map(nameOf))
    }
  } catch {
    // An unparsable workflow file just means no edges.
  }
  return out
}

export function nodeStatus(status: string, conclusion?: string): NodeStatus {
  if (status === "in_progress") return "running"
  if (status === "queued" || status === "waiting" || status === "pending" || status === "requested")
    return "pending"
  if (conclusion === "success") return "done"
  if (conclusion === "skipped" || conclusion === "neutral") return "skipped"
  if (conclusion === "cancelled") return "cancelled"
  if (conclusion === "failure" || conclusion === "timed_out" || conclusion === "startup_failure")
    return "failed"
  return status === "completed" ? "incomplete" : "pending"
}

export const seconds = (a?: string, b?: string) => {
  if (!a || !b) return undefined
  const s = (Date.parse(b) - Date.parse(a)) / 1000
  return Number.isFinite(s) && s >= 0 ? s : undefined
}

/**
 * Jobs as a graph. Edges come only from the workflow's `needs`; a matrix job ("test (a, b)") maps
 * to its base name. Jobs whose dependencies are unknown stand alone, never guessed.
 */
export function jobGraph(
  jobs: Job[],
  needs: Map<string, string[]>,
  fmt: (s: number) => string,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const base = (name: string) => name.replace(/ \(.*\)$/, "")
  const byBase = new Map<string, Job[]>()
  for (const j of jobs) byBase.set(base(j.name), [...(byBase.get(base(j.name)) ?? []), j])
  const nodes = jobs.map((j): GraphNode => {
    const d = seconds(j.startedAt, j.completedAt)
    return {
      id: String(j.id),
      label: j.name,
      status: nodeStatus(j.status, j.conclusion),
      meta: d !== undefined ? fmt(d) : undefined,
    }
  })
  const edges: GraphEdge[] = []
  for (const j of jobs)
    for (const dep of needs.get(base(j.name)) ?? needs.get(j.name) ?? [])
      for (const parent of byBase.get(dep) ?? []) edges.push({ from: String(parent.id), to: String(j.id) })
  return { nodes, edges }
}

export function investigatePrompt(run: RunDetail, log: string[]): string {
  const failed = run.jobs.filter((j) => j.conclusion === "failure").map((j) => j.name)
  return [
    `The GitHub Actions run "${run.title}" (${run.workflow}, branch ${run.branch}, commit ${run.headSha.slice(0, 7)}) failed${failed.length ? ` in: ${failed.join(", ")}` : ""}.`,
    `Find the root cause from the log below and the code, fix it with minimal changes, and run the failing command locally if possible. Do not disable or skip checks. Run URL: ${run.url}`,
    "```",
    log.slice(-150).join("\n"),
    "```",
  ].join("\n\n")
}

import { useKeyboard } from "@opentui/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Spinner, formatDuration, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import * as git from "../../features/git/git"
import * as gh from "../../features/git/github"
import { STATUS_GLYPH, type NodeStatus } from "../../features/graph/layout"
import { wrap } from "../../features/workflow/inspect"
import { fitPath } from "../../features/git/path-display"
import { DiffView, useDiffRows } from "../components/DiffView"
import { Graph } from "../components/Graph"
import { useTheme } from "../theme-context"

type Tab = "changes" | "pulls" | "actions"
const TABS: { id: Tab; label: string }[] = [
  { id: "changes", label: "Changes" },
  { id: "pulls", label: "Pull requests" },
  { id: "actions", label: "Actions" },
]

export interface GitViewProps {
  cwd: string
  width: number
  height: number
  initialTab?: Tab
  /** A changed file (repository-relative) to select once the changes load, e.g. from the sidebar. */
  initialPath?: string
  onClose: () => void
  /** Hands a prompt to the agent (closes the view). */
  onAgent: (prompt: string) => void
  notice: (level: "info" | "warn" | "error" | "success", text: string) => void
}

/** Keeps a list index inside its list after a move; an empty list stays at 0, never -1. */
export function clampSelection(index: number, length: number): number {
  return Math.max(0, Math.min(index, length - 1))
}

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (!Number.isFinite(s)) return ""
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

function useAsync<T>(load: (() => Promise<T>) | null, deps: unknown[], pollMs?: number) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!load) return
    let live = true
    const run = () => {
      setLoading(true)
      load()
        .then((d) => live && (setData(d), setError(null)))
        .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
        .finally(() => live && setLoading(false))
    }
    run()
    const id = pollMs ? setInterval(run, pollMs) : undefined
    return () => {
      live = false
      if (id) clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, pollMs])
  return { data, error, loading, reload: () => setNonce((n) => n + 1), setData }
}

/**
 * Git and GitHub without leaving the terminal: working-tree changes with diffs, staging and commit;
 * pull requests with checks and review state; Actions runs with jobs, a `needs` graph and failed
 * logs. Everything comes from `git` and `gh` output; writes that leave the machine ask twice.
 */
export function GitView(props: GitViewProps) {
  const { theme } = useTheme()
  const [tab, setTab] = useState<Tab>(props.initialTab ?? "changes")
  const [root, setRoot] = useState<string | null | undefined>(undefined)
  const [ghError, setGhError] = useState<string | null | undefined>(undefined)
  const [armed, setArmed] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // Lives here, not in the changes tab, so the tab keys can stand down while a commit message is typed.
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    void git.repoRoot(props.cwd).then(setRoot)
    void gh.ghAvailable(props.cwd).then(setGhError)
  }, [props.cwd])

  const inner = Math.max(50, props.width - 6)
  const leftW = Math.max(30, Math.min(56, Math.floor(inner * 0.4)))
  const rightW = inner - leftW - 2
  const bodyH = Math.max(6, props.height - 6)

  const act = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label)
    try {
      await fn()
      if (done) props.notice("success", done)
      return true
    } catch (e) {
      props.notice("error", e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  /** Two-step confirmation for actions with effects outside the working tree. */
  const confirm = (key: string, run: () => void) => {
    if (armed === key) {
      setArmed(null)
      run()
    } else setArmed(key)
  }

  const shared = {
    theme,
    inner,
    leftW,
    rightW,
    bodyH,
    act,
    confirm,
    armed,
    setArmed,
    composing,
    setComposing,
    props,
  }

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={props.width}
      height={props.height}
      zIndex={9}
      backgroundColor={theme.bg}
    >
      <box flexDirection="column" paddingLeft={3} paddingRight={3} paddingTop={1} height={props.height}>
        <box flexDirection="row">
          <text flexGrow={1}>
            {TABS.map((t, i) => (
              <span key={t.id} fg={t.id === tab ? theme.fg : theme.subtle}>
                {t.id === tab ? <strong>{t.label}</strong> : t.label}
                {i < TABS.length - 1 ? "   " : ""}
              </span>
            ))}
          </text>
          <text fg={theme.subtle}>
            {busy ? `${busy}…` : root ? truncate(root.replace(process.env.HOME ?? "~", "~"), 40) : ""}
          </text>
        </box>
        <box flexDirection="column" height={bodyH + 1} marginTop={1}>
          {root === undefined ? (
            <text fg={theme.subtle}>Loading…</text>
          ) : root === null ? (
            <text fg={theme.subtle}>{`${props.cwd} is not inside a Git repository.`}</text>
          ) : tab === "changes" ? (
            <ChangesTab root={root} {...shared} />
          ) : ghError === undefined ? (
            <text fg={theme.subtle}>Checking GitHub CLI…</text>
          ) : ghError ? (
            <text fg={theme.warning}>{ghError}</text>
          ) : tab === "pulls" ? (
            <PullsTab root={root} {...shared} />
          ) : (
            <ActionsTab root={root} {...shared} />
          )}
        </box>
        <TabKeys
          tab={tab}
          setTab={setTab}
          onClose={props.onClose}
          armed={armed}
          setArmed={setArmed}
          composing={composing}
        />
      </box>
    </box>
  )
}

function TabKeys(p: {
  tab: Tab
  setTab: (t: Tab) => void
  onClose: () => void
  armed: string | null
  setArmed: (v: string | null) => void
  composing: boolean
}) {
  const { theme } = useTheme()
  useKeyboard((key) => {
    // A commit message is being typed: tab and digits are text, and esc belongs to the composer.
    if (p.composing) return
    if (key.name === "tab") {
      const i = TABS.findIndex((t) => t.id === p.tab)
      p.setTab(TABS[(i + (key.shift ? TABS.length - 1 : 1)) % TABS.length]!.id)
      return
    }
    if (key.sequence === "1" || key.sequence === "2" || key.sequence === "3")
      return p.setTab(TABS[Number(key.sequence) - 1]!.id)
    if (key.name === "escape") {
      if (p.armed) return p.setArmed(null)
      key.preventDefault()
      return p.onClose()
    }
  })
  return (
    <text fg={p.armed ? theme.warning : theme.subtle}>
      {p.composing
        ? "type the commit message · enter commit · esc cancel"
        : p.armed
          ? "press the same key again to confirm · esc cancels"
          : "tab / 1 2 3 switch · esc close"}
    </text>
  )
}

type Shared = {
  theme: ReturnType<typeof useTheme>["theme"]
  inner: number
  leftW: number
  rightW: number
  bodyH: number
  act: (label: string, fn: () => Promise<unknown>, done?: string) => Promise<boolean>
  confirm: (key: string, run: () => void) => void
  armed: string | null
  setArmed: (v: string | null) => void
  composing: boolean
  setComposing: (v: boolean) => void
  props: GitViewProps
}

/** A windowed, clickable list that keeps the selection in view. */
function List<T>(p: {
  items: T[]
  sel: number
  height: number
  width: number
  onPick: (i: number) => void
  render: (item: T, selected: boolean) => React.ReactNode
}) {
  const { theme } = useTheme()
  const start = Math.min(
    Math.max(0, p.sel - Math.floor(p.height / 2)),
    Math.max(0, p.items.length - p.height),
  )
  return (
    <box
      flexDirection="column"
      width={p.width}
      height={p.height}
      onMouseScroll={(e) => {
        if (!e.scroll) return
        p.onPick(clampSelection(p.sel + (e.scroll.direction === "up" ? -1 : 1), p.items.length))
      }}
    >
      {p.items.slice(start, start + p.height).map((item, j) => {
        const i = start + j
        return (
          <box
            key={i}
            flexDirection="row"
            backgroundColor={i === p.sel ? theme.selection : undefined}
            onMouseDown={() => p.onPick(i)}
          >
            <text width={2} fg={theme.accent}>
              {i === p.sel ? "→" : " "}
            </text>
            {p.render(item, i === p.sel)}
          </box>
        )
      })}
    </box>
  )
}

function Scrolled({
  lines,
  height,
  offset,
}: {
  lines: { text: string; fg: string }[]
  height: number
  offset: number
}) {
  return (
    <box flexDirection="column" height={height}>
      {lines.slice(offset, offset + height).map((l, i) => (
        <text key={i} fg={l.fg}>
          {l.text || " "}
        </text>
      ))}
    </box>
  )
}

/** A changed file in the list: its name, then its folder dimmed, so similar paths stay apart. */
function ListPath({ path, width, selected }: { path: string; width: number; selected: boolean }) {
  const { theme } = useTheme()
  const { name, dir } = fitPath(path, Math.max(1, width))
  return (
    <text wrapMode="none">
      <span fg={selected ? theme.fg : theme.muted}>{name}</span>
      <span fg={theme.subtle}>{dir ? ` ${dir}` : ""}</span>
    </text>
  )
}

/** The diff pane's title: file name, folder, which side is shown, and the line counts. */
function DiffHeader({
  path,
  mode,
  switchable,
  added,
  removed,
  width,
}: {
  path: string
  mode: string
  switchable: boolean
  added: number
  removed: number
  width: number
}) {
  const { theme } = useTheme()
  const counts = `+${added} −${removed}`
  const tail = `  ${mode}${switchable ? " · v switch" : ""}  `
  const { name, dir } = fitPath(path, Math.max(1, width - tail.length - counts.length))
  return (
    <box flexDirection="row" height={1} flexShrink={0} marginBottom={1}>
      <text flexGrow={1} wrapMode="none">
        <span fg={theme.fg}>
          <strong>{name}</strong>
        </span>
        <span fg={theme.subtle}>{dir ? ` ${dir}` : ""}</span>
        <span fg={theme.subtle}>{tail}</span>
      </text>
      <text wrapMode="none">
        <span fg={theme.diffAdd}>{`+${added}`}</span>
        <span fg={theme.diffDel}>{` −${removed}`}</span>
      </text>
    </box>
  )
}

const statusColor = (theme: Shared["theme"], s: NodeStatus) =>
  s === "done"
    ? theme.success
    : s === "failed"
      ? theme.error
      : s === "running"
        ? theme.accent
        : s === "cancelled" || s === "incomplete"
          ? theme.warning
          : theme.subtle

function StatusMark({ status }: { status: NodeStatus }) {
  const { theme } = useTheme()
  if (status === "running") return <Spinner color={theme.accent} />
  return <span fg={statusColor(theme, status)}>{STATUS_GLYPH[status]}</span>
}

/* ───────────────────────────── Changes ───────────────────────────── */

function ChangesTab({
  root,
  theme,
  leftW,
  rightW,
  bodyH,
  act,
  confirm,
  composing,
  setComposing,
  props,
}: Shared & { root: string }) {
  const status = useAsync(() => git.repoStatus(root), [root], 4000)
  const commits = useAsync(() => git.recentCommits(root, 6), [root])
  const [sel, setSel] = useState(0)
  const [stagedView, setStagedView] = useState<boolean | null>(null)
  const [scroll, setScroll] = useState(0)
  const [message, setMessage] = useState("")
  const files = status.data?.files ?? []
  const file = files[clampSelection(sel, files.length)]
  const hasStaged = !!file && file.staged !== "." && !file.untracked
  const hasUnstaged = !!file && (file.unstaged !== "." || file.untracked)
  const showStaged = stagedView ?? (hasStaged && !hasUnstaged)
  const diff = useAsync(file ? () => git.fileDiff(root, file, showStaged) : null, [
    root,
    file?.path,
    file?.staged,
    file?.unstaged,
    showStaged,
  ])
  const stagedCount = files.filter((f) => f.staged !== "." && !f.untracked).length

  const pick = (i: number) => {
    setSel(i)
    setScroll(0)
    setStagedView(null)
  }
  // Select the file the view was opened for, once, as soon as the changes are known.
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || !props.initialPath || !status.data) return
    focused.current = true
    const index = status.data.files.findIndex((f) => f.path === props.initialPath)
    if (index >= 0) pick(index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.data, props.initialPath])
  const refresh = () => {
    status.reload()
    commits.reload()
  }

  useKeyboard((key) => {
    if (composing) {
      if (key.name === "escape") {
        key.preventDefault()
        setComposing(false)
      } else if (key.name === "return" && message.trim()) {
        setComposing(false)
        void act("Committing", () => git.commit(root, message.trim()), "Committed.").then(
          (ok) => ok && (setMessage(""), refresh()),
        )
      }
      return
    }
    if (key.name === "down" || key.sequence === "j") return pick(clampSelection(sel + 1, files.length))
    if (key.name === "up" || key.sequence === "k") return pick(clampSelection(sel - 1, files.length))
    if (key.name === "pagedown") return setScroll((s) => s + bodyH - 4)
    if (key.name === "pageup") return setScroll((s) => Math.max(0, s - (bodyH - 4)))
    if (key.name === "space" && file) {
      const fn = hasUnstaged ? () => git.stage(root, file.path) : () => git.unstage(root, file.path)
      return void act(hasUnstaged ? "Staging" : "Unstaging", fn).then(refresh)
    }
    if (key.sequence === "a") return void act("Staging all", () => git.stageAll(root)).then(refresh)
    if (key.sequence === "v" && hasStaged && hasUnstaged) return setStagedView(!showStaged)
    if (key.sequence === "c") {
      if (!stagedCount) return props.notice("warn", "Nothing staged. Stage files with space or a.")
      return setComposing(true)
    }
    if (key.sequence === "r" && status.data?.files.length) return props.onAgent(git.reviewPrompt(status.data))
    if (key.sequence === "P")
      return confirm("push", () => void act("Pushing", () => git.push(root), "Pushed.").then(refresh))
    if (key.sequence === "R") return refresh()
  })

  const s = status.data
  const letter = (f: git.FileChange) =>
    f.untracked ? "?" : f.conflicted ? "U" : f.staged !== "." ? f.staged : f.unstaged
  const tone = (f: git.FileChange) =>
    f.conflicted
      ? theme.error
      : f.untracked
        ? theme.subtle
        : letter(f) === "D"
          ? theme.error
          : letter(f) === "A"
            ? theme.success
            : theme.warning
  const diffView = useDiffRows(diff.data ?? undefined)
  const diffHeight = bodyH - 4
  const listH = Math.max(3, bodyH - 9)

  return (
    <box flexDirection="column">
      <text>
        <span fg={theme.fg}>{s ? ` ${s.branch}` : " …"}</span>
        <span fg={theme.subtle}>{s?.upstream ? `  → ${s.upstream}` : s ? "  no upstream" : ""}</span>
        <span fg={s?.ahead ? theme.accent : theme.subtle}>{s ? `  ↑${s.ahead}` : ""}</span>
        <span fg={s?.behind ? theme.warning : theme.subtle}>{s ? ` ↓${s.behind}` : ""}</span>
        <span fg={theme.subtle}>{s ? `  ·  ${files.length} changed · ${stagedCount} staged` : ""}</span>
      </text>
      {status.error ? <text fg={theme.error}>{status.error}</text> : null}
      <box flexDirection="row" marginTop={1}>
        <box flexDirection="column" width={leftW}>
          {files.length === 0 ? (
            <text fg={theme.subtle}>{status.data ? "Working tree clean." : "Loading…"}</text>
          ) : (
            <List
              items={files}
              sel={sel}
              height={listH}
              width={leftW}
              onPick={pick}
              render={(f, isSel) => (
                <>
                  <text width={2} fg={f.staged !== "." && !f.untracked ? theme.success : theme.subtle}>
                    {f.staged !== "." && !f.untracked ? "●" : "○"}
                  </text>
                  <text width={2} fg={tone(f)}>
                    {letter(f)}
                  </text>
                  <ListPath path={f.path} width={leftW - 7} selected={isSel} />
                </>
              )}
            />
          )}
          <text fg={theme.subtle} marginTop={1}>
            Recent commits
          </text>
          {(commits.data ?? []).slice(0, 5).map((c) => (
            <text key={c.sha}>
              <span fg={theme.subtle}>{`${c.sha} `}</span>
              <span fg={theme.muted}>{truncate(c.subject, leftW - 10)}</span>
            </text>
          ))}
        </box>
        <box
          flexDirection="column"
          width={rightW}
          marginLeft={2}
          border={["left"]}
          borderColor={theme.border}
          paddingLeft={1}
        >
          {file ? (
            <DiffHeader
              path={file.path}
              mode={file.untracked ? "new file" : showStaged ? "staged" : "unstaged"}
              switchable={hasStaged && hasUnstaged}
              added={diffView.added}
              removed={diffView.removed}
              width={rightW - 1}
            />
          ) : (
            <text> </text>
          )}
          {diff.error ? (
            <text fg={theme.error}>{diff.error}</text>
          ) : file && diff.data && diffView.rows.length === 0 ? (
            <text fg={theme.subtle}>No textual changes (mode or binary change).</text>
          ) : (
            <DiffView
              rows={diffView.rows}
              digits={diffView.digits}
              width={rightW - 1}
              height={diffHeight}
              offset={Math.min(scroll, Math.max(0, diffView.rows.length - diffHeight))}
            />
          )}
        </box>
      </box>
      {composing ? (
        <box
          flexDirection="row"
          border
          borderStyle="rounded"
          borderColor={theme.borderStrong}
          paddingLeft={1}
        >
          <text width={9} fg={theme.subtle}>
            commit ›
          </text>
          <input
            focused
            flexGrow={1}
            value={message}
            placeholder="Commit message (enter to commit, esc to cancel)"
            placeholderColor={theme.subtle}
            textColor={theme.fg}
            backgroundColor={theme.bg}
            focusedBackgroundColor={theme.bg}
            onInput={(v: string) => setMessage(v)}
          />
        </box>
      ) : (
        <text fg={theme.subtle}>
          ↑↓ file · space stage/unstage · a stage all · c commit · P push · r review with agent · pgup/pgdn
          diff · R refresh
        </text>
      )}
    </box>
  )
}

/* ─────────────────────────── Pull requests ─────────────────────────── */

const checksState = (checks: gh.Check[]): NodeStatus => {
  if (!checks.length) return "skipped"
  const st = checks.map((c) =>
    gh.nodeStatus(c.status === "completed" || !c.status ? "completed" : c.status, c.conclusion),
  )
  if (st.includes("failed")) return "failed"
  if (st.includes("running") || st.includes("pending")) return "running"
  return "done"
}

function PullsTab({ root, theme, leftW, rightW, bodyH, act, confirm }: Shared & { root: string }) {
  const list = useAsync(() => gh.listPulls(root), [root], 30_000)
  const [sel, setSel] = useState(0)
  const [scroll, setScroll] = useState(0)
  const pulls = list.data ?? []
  const pr = pulls[clampSelection(sel, pulls.length)]
  const detail = useAsync(pr ? () => gh.pullDetail(root, pr.number) : null, [root, pr?.number])

  useKeyboard((key) => {
    if (key.name === "down" || key.sequence === "j")
      return (setSel(clampSelection(sel + 1, pulls.length)), setScroll(0))
    if (key.name === "up" || key.sequence === "k")
      return (setSel(clampSelection(sel - 1, pulls.length)), setScroll(0))
    if (key.name === "pagedown") return setScroll((s) => s + bodyH - 4)
    if (key.name === "pageup") return setScroll((s) => Math.max(0, s - (bodyH - 4)))
    if (key.sequence === "o" && pr) return void act("Opening", () => gh.openInBrowser(root, "pr", pr.number))
    if (key.sequence === "n")
      return confirm(
        "create-pr",
        () =>
          void act("Creating pull request", () => gh.createPull(root), "Pull request created.").then(
            list.reload,
          ),
      )
    if (key.sequence === "R") return (list.reload(), detail.reload())
  })

  const d = detail.data
  const lines: { text: string; fg: string }[] = []
  if (d) {
    lines.push({ text: `#${d.number} ${d.title}`, fg: theme.fg })
    lines.push({ text: `${d.author} wants to merge ${d.branch} into ${d.baseRefName}`, fg: theme.muted })
    lines.push({
      text: `${d.isDraft ? "draft · " : ""}${d.state.toLowerCase()} · review ${(d.reviewDecision ?? "none").toLowerCase().replace(/_/g, " ")} · mergeable ${(d.mergeable ?? "unknown").toLowerCase()}`,
      fg: theme.muted,
    })
    lines.push({
      text: `+${d.additions} −${d.deletions} in ${d.changedFiles} files · ${d.commits.length} commits`,
      fg: theme.subtle,
    })
    lines.push({ text: "", fg: theme.subtle }, { text: `Checks (${d.checks.length})`, fg: theme.subtle })
    for (const c of d.checks) {
      const st = gh.nodeStatus(c.status === "completed" || !c.status ? "completed" : c.status, c.conclusion)
      lines.push({ text: `${STATUS_GLYPH[st]} ${c.name}`, fg: statusColor(theme, st) })
    }
    lines.push({ text: "", fg: theme.subtle }, { text: "Commits", fg: theme.subtle })
    for (const c of d.commits.slice(-12)) lines.push({ text: `${c.oid} ${c.headline}`, fg: theme.muted })
    if (d.body.trim()) {
      lines.push({ text: "", fg: theme.subtle }, { text: "Description", fg: theme.subtle })
      for (const w of wrap(d.body, rightW - 2)) lines.push({ text: w, fg: theme.muted })
    }
  }
  const viewH = bodyH - 1

  return (
    <box flexDirection="column">
      {list.error ? <text fg={theme.error}>{truncate(list.error, leftW + rightW)}</text> : null}
      <box flexDirection="row">
        {pulls.length === 0 ? (
          <text width={leftW} fg={theme.subtle}>
            {list.data ? "No open pull requests. n creates one from this branch." : "Loading…"}
          </text>
        ) : (
          <List
            items={pulls}
            sel={sel}
            height={viewH}
            width={leftW}
            onPick={(i) => (setSel(i), setScroll(0))}
            render={(p, isSel) => (
              <>
                <text width={2}>
                  <StatusMark status={checksState(p.checks)} />
                </text>
                <text width={7} fg={theme.subtle}>{`#${p.number}`}</text>
                <text fg={isSel ? theme.fg : p.isDraft ? theme.subtle : theme.muted}>
                  {truncate(p.title, leftW - 18)}
                </text>
              </>
            )}
          />
        )}
        <box
          flexDirection="column"
          width={rightW}
          marginLeft={2}
          border={["left"]}
          borderColor={theme.border}
          paddingLeft={1}
        >
          {detail.error ? (
            <text fg={theme.error}>{detail.error}</text>
          ) : !d ? (
            <text fg={theme.subtle}>{pr ? "Loading…" : ""}</text>
          ) : (
            <Scrolled
              lines={lines.map((l) => ({ ...l, text: truncate(l.text, rightW - 2) }))}
              height={viewH}
              offset={Math.min(scroll, Math.max(0, lines.length - viewH))}
            />
          )}
        </box>
      </box>
      <text fg={theme.subtle}>
        ↑↓ select · o open in browser · n new PR from this branch · pgup/pgdn scroll · R refresh
      </text>
    </box>
  )
}

/* ───────────────────────────── Actions ───────────────────────────── */

type RunView = "jobs" | "graph" | "log"

function ActionsTab({ root, theme, leftW, rightW, bodyH, act, confirm, props }: Shared & { root: string }) {
  const list = useAsync(() => gh.listRuns(root), [root], 15_000)
  const [sel, setSel] = useState(0)
  const [view, setView] = useState<RunView>("jobs")
  const [scroll, setScroll] = useState<number | null>(null)
  const [log, setLog] = useState<{ id: number; lines: string[] } | null>(null)
  const runs = list.data ?? []
  const run = runs[clampSelection(sel, runs.length)]
  const live = run && run.status !== "completed"
  const detail = useAsync(
    run ? () => gh.runDetail(root, run.id) : null,
    [root, run?.id],
    live ? 5000 : undefined,
  )
  const needs = useAsync(run ? () => gh.jobNeeds(root, run.workflowId) : null, [root, run?.workflowId])
  const [jobSel, setJobSel] = useState(0)
  const d = detail.data && detail.data.id === run?.id ? detail.data : null

  const loadLog = useCallback(async () => {
    if (!run) return null
    if (log?.id === run.id) return log.lines
    let lines: string[] = []
    const ok = await act("Fetching failed log", async () => {
      lines = await gh.failedLog(root, run.id)
    })
    if (!ok) return null
    setLog({ id: run.id, lines })
    return lines
  }, [run, log, root])

  const pick = (i: number) => {
    setSel(i)
    setScroll(null)
    setJobSel(0)
    if (view === "log") setView("jobs")
  }

  useKeyboard((key) => {
    if (key.name === "down" || key.sequence === "j") return pick(clampSelection(sel + 1, runs.length))
    if (key.name === "up" || key.sequence === "k") return pick(clampSelection(sel - 1, runs.length))
    if (key.name === "right" && d) return setJobSel((j) => clampSelection(j + 1, d.jobs.length))
    if (key.name === "left" && d) return setJobSel((j) => clampSelection(j - 1, d.jobs.length))
    if (key.name === "pagedown") return setScroll((s) => (s ?? 0) + bodyH - 4)
    if (key.name === "pageup") return setScroll((s) => Math.max(0, (s ?? 0) - (bodyH - 4)))
    if (key.sequence === "g") return setView((v) => (v === "graph" ? "jobs" : "graph"))
    if (key.sequence === "l" && run) return void loadLog().then((l) => l && (setView("log"), setScroll(null)))
    if (key.sequence === "i" && d && d.conclusion === "failure")
      return void loadLog().then((l) => l && props.onAgent(gh.investigatePrompt(d, l)))
    if (key.sequence === "o" && run) return void act("Opening", () => gh.openInBrowser(root, "run", run.id))
    if (key.sequence === "F" && run && run.conclusion === "failure")
      return confirm(
        "rerun",
        () =>
          void act("Re-running failed jobs", () => gh.rerunFailed(root, run.id), "Re-run requested.").then(
            list.reload,
          ),
      )
    if (key.sequence === "x" && live)
      return confirm(
        "cancel",
        () =>
          void act("Cancelling run", () => gh.cancelRun(root, run.id), "Cancel requested.").then(list.reload),
      )
    if (key.sequence === "R") return (list.reload(), detail.reload())
  })

  const viewH = bodyH - 2
  const job = d?.jobs[clampSelection(jobSel, d?.jobs.length ?? 0)]
  const lines: { text: string; fg: string }[] = []
  if (d && view === "jobs") {
    for (const [i, j] of d.jobs.entries()) {
      const st = gh.nodeStatus(j.status, j.conclusion)
      const secs = st === "skipped" ? undefined : gh.seconds(j.startedAt, j.completedAt)
      const dur = secs !== undefined ? formatDuration(secs) : ""
      lines.push({
        text: `${i === jobSel ? "→" : " "} ${STATUS_GLYPH[st]} ${j.name}${dur ? `  ${dur}` : ""}`,
        fg: i === jobSel ? theme.fg : statusColor(theme, st),
      })
      if (i === jobSel || st === "failed")
        for (const s of j.steps) {
          const ss = gh.nodeStatus(s.status, s.conclusion)
          if (i !== jobSel && ss !== "failed") continue
          lines.push({
            text: `      ${STATUS_GLYPH[ss]} ${s.name}`,
            fg: ss === "failed" ? theme.error : ss === "running" ? theme.accent : theme.subtle,
          })
        }
    }
  }
  if (view === "log" && log?.id === run?.id)
    for (const l of log!.lines)
      lines.push({ text: l, fg: /error|fail|✗/i.test(l) ? theme.error : theme.muted })
  const follow = view === "log"
  const maxScroll = Math.max(0, lines.length - viewH)
  const offset = scroll === null ? (follow ? maxScroll : 0) : Math.min(scroll, maxScroll)
  const graph = d ? gh.jobGraph(d.jobs, needs.data ?? new Map(), formatDuration) : null

  return (
    <box flexDirection="column">
      {list.error ? <text fg={theme.error}>{truncate(list.error, leftW + rightW)}</text> : null}
      <box flexDirection="row">
        {runs.length === 0 ? (
          <text width={leftW} fg={theme.subtle}>
            {list.data ? "No workflow runs." : "Loading…"}
          </text>
        ) : (
          <List
            items={runs}
            sel={sel}
            height={bodyH - 1}
            width={leftW}
            onPick={pick}
            render={(r, isSel) => (
              <>
                <text width={2}>
                  <StatusMark status={gh.nodeStatus(r.status, r.conclusion)} />
                </text>
                <text flexGrow={1} fg={isSel ? theme.fg : theme.muted}>
                  {truncate(r.title, leftW - 14)}
                </text>
                <text fg={theme.subtle}>{ago(r.createdAt)}</text>
              </>
            )}
          />
        )}
        <box
          flexDirection="column"
          width={rightW}
          marginLeft={2}
          border={["left"]}
          borderColor={theme.border}
          paddingLeft={1}
        >
          {run ? (
            <text>
              <span fg={theme.fg}>{truncate(run.workflow, 30)}</span>
              <span
                fg={theme.subtle}
              >{`  ${run.branch} · ${run.event} · ${run.conclusion ?? run.status}`}</span>
            </text>
          ) : null}
          {detail.error ? (
            <text fg={theme.error}>{detail.error}</text>
          ) : !d ? (
            <text fg={theme.subtle}>{run ? "Loading…" : ""}</text>
          ) : view === "graph" && graph ? (
            <>
              <text fg={theme.subtle}>
                {needs.data?.size
                  ? "jobs by needs · ←→ select"
                  : "no needs found in the workflow file; jobs shown unconnected"}
              </text>
              <Graph
                {...graph}
                width={rightW - 2}
                height={viewH - 1}
                selectedId={job ? String(job.id) : undefined}
                boxWidth={26}
              />
            </>
          ) : (
            <Scrolled
              lines={lines.map((l) => ({ ...l, text: truncate(l.text, rightW - 2) }))}
              height={viewH}
              offset={offset}
            />
          )}
        </box>
      </box>
      <text fg={theme.subtle}>
        {`↑↓ run · ←→ job · g ${view === "graph" ? "jobs" : "graph"} · l failed log${d?.conclusion === "failure" ? " · i investigate with agent · F rerun failed" : ""}${live ? " · x cancel" : ""} · o browser · R refresh`}
      </text>
    </box>
  )
}

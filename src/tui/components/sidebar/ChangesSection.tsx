import { useKeyboard } from "@opentui/react"
import { useState } from "react"
import type { Theme } from "../../../design-system/tokens"
import type { ChangedFile, ChangesSnapshot } from "../../../features/sidebar/changes"
import type { FileStatus } from "../../../features/sidebar/file-tree"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

const WHEEL_STEP_ROWS = 3
/** The status letter and the space after it. */
const STATUS_COLUMNS = 2
/** The session mark (` •`) after the name. */
const MARK_COLUMNS = 2

const STATUS_MARK: Record<FileStatus, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  untracked: "?",
  conflicted: "!",
}

export const statusColor = (status: FileStatus, theme: Theme): string =>
  ({
    modified: theme.warning,
    added: theme.success,
    deleted: theme.error,
    untracked: theme.info,
    conflicted: theme.error,
  })[status]

/** `+12 −3`, or nothing when git gave no counts (untracked, binary). */
export function lineCounts(file: Pick<ChangedFile, "added" | "removed">): { added: string; removed: string } {
  return {
    added: file.added === undefined ? "" : `+${file.added}`,
    removed: file.removed === undefined || file.removed === 0 ? "" : `−${file.removed}`,
  }
}

/**
 * A repository path as the file name followed by its folder, fitting `max` columns: the name is what
 * you scan for, so it comes first and stays whole; the folder after it is cut at the end.
 */
export function fitPath(path: string, max: number): { name: string; dir: string } {
  const slash = path.lastIndexOf("/")
  const name = path.slice(slash + 1)
  const dir = slash >= 0 ? path.slice(0, slash) : ""
  if (name.length >= max) return { name: clipText(name, max), dir: "" }
  const room = max - name.length - 1
  return { name, dir: dir && room >= 2 ? clipText(dir, room) : "" }
}

/** Rows the section wants: the branch line, one per file (at least the empty-state row). */
export function changesRowCount(snapshot: ChangesSnapshot | null): number {
  return 2 + Math.max(1, snapshot?.files.length ?? 0)
}

/**
 * The repository's changes against HEAD: one row per file with its status, folder and name, and
 * the lines added and removed. Files this session wrote carry a dot. Enter opens the diff.
 */
export function ChangesSection({
  snapshot,
  error,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
  onOpenDiff,
  onInsert,
}: {
  /** Undefined while loading, null outside a git repository. */
  snapshot: ChangesSnapshot | null | undefined
  error: string | null
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
  onOpenDiff: (file: ChangedFile) => void
  onInsert: (file: ChangedFile) => void
}) {
  const { theme } = useTheme()
  const files = snapshot?.files ?? []
  const [cursorPath, setCursorPath] = useState<string | null>(null)
  const found = files.findIndex((f) => f.path === cursorPath)
  const cursor = Math.max(0, found)
  const current = files[cursor]

  const moveTo = (index: number) => {
    const target = files[Math.min(files.length - 1, Math.max(0, index))]
    if (target) setCursorPath(target.path)
  }

  useKeyboard((key) => {
    if (!active || collapsed || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") return moveTo(cursor + 1)
    if (key.name === "up" || key.sequence === "k") return moveTo(cursor - 1)
    if (!current) return
    if (key.name === "return" || key.name === "space") return onOpenDiff(current)
    if (key.sequence === "a") return onInsert(current)
  })

  const meta = snapshot
    ? files.length === 0
      ? "clean"
      : `${files.length} ${files.length === 1 ? "file" : "files"} · +${snapshot.added} −${snapshot.removed}`
    : undefined
  const capacity = Math.max(1, rows - 2)
  const start = windowStart(files.length, cursor, capacity)
  const shown = files.slice(start, start + capacity)
  // Counts line up in two right-aligned columns sized to the rows on screen.
  const addedWidth = Math.max(0, ...shown.map((f) => lineCounts(f).added.length))
  const removedWidth = Math.max(0, ...shown.map((f) => lineCounts(f).removed.length))
  const countsWidth = addedWidth || removedWidth ? 1 + addedWidth + (removedWidth ? 1 + removedWidth : 0) : 0
  const inner = Math.max(1, width - BODY_INDENT)

  const message = (text: string, color: string) => (
    <text fg={color} wrapMode="none">
      {clipText(` ${text}`, width)}
    </text>
  )

  const branch = snapshot ? (
    <box height={1} flexShrink={0} paddingLeft={BODY_INDENT}>
      <text wrapMode="none">
        <span fg={theme.subtle}>⎇ </span>
        <span fg={theme.fg}>{clipText(snapshot.branch, Math.max(1, inner - 14))}</span>
        {snapshot.upstream ? (
          <span fg={snapshot.ahead || snapshot.behind ? theme.warning : theme.subtle}>
            {`  ↑${snapshot.ahead} ↓${snapshot.behind}`}
          </span>
        ) : (
          <span fg={theme.subtle}>{"  no upstream"}</span>
        )}
      </text>
    </box>
  ) : null

  return (
    <Section
      title="Changes"
      meta={meta}
      metaColor={files.length > 0 ? theme.warning : theme.success}
      rows={rows}
      width={width}
      active={active}
      onSelect={onSelect}
      collapsed={collapsed}
      onToggle={onToggle}
    >
      {branch}
      <box
        flexDirection="column"
        flexShrink={0}
        onMouseScroll={(e) => {
          if (!e.scroll) return
          moveTo(cursor + (e.scroll.direction === "up" ? -WHEEL_STEP_ROWS : WHEEL_STEP_ROWS))
        }}
      >
        {error
          ? message(`Could not read changes: ${error}`, theme.error)
          : snapshot === undefined
            ? message("Reading changes…", theme.subtle)
            : snapshot === null
              ? message("Not a git repository · t shows files", theme.subtle)
              : files.length === 0
                ? message("No changes · the branch is clean", theme.subtle)
                : shown.map((file, i) => {
                    const index = start + i
                    const counts = lineCounts(file)
                    const room = Math.max(1, inner - STATUS_COLUMNS - MARK_COLUMNS - countsWidth)
                    const { dir, name } = fitPath(file.path, room)
                    const color = statusColor(file.status, theme)
                    return (
                      <Row
                        key={file.path}
                        selected={active && index === cursor}
                        onClick={() => {
                          onSelect()
                          if (index === cursor) onOpenDiff(file)
                          else setCursorPath(file.path)
                        }}
                      >
                        <text width={STATUS_COLUMNS} fg={color} wrapMode="none">
                          {STATUS_MARK[file.status]}
                        </text>
                        <text flexGrow={1} wrapMode="none">
                          <span fg={file.bySession ? theme.fg : theme.muted}>{name}</span>
                          <span fg={theme.accent}>{file.bySession ? " •" : ""}</span>
                          <span fg={theme.subtle}>{dir ? ` ${dir}` : ""}</span>
                        </text>
                        {countsWidth ? (
                          <text width={countsWidth} wrapMode="none">
                            <span fg={theme.success}>{` ${counts.added.padStart(addedWidth)}`}</span>
                            <span fg={theme.error}>
                              {removedWidth ? ` ${counts.removed.padStart(removedWidth)}` : ""}
                            </span>
                          </text>
                        ) : null}
                      </Row>
                    )
                  })}
      </box>
    </Section>
  )
}

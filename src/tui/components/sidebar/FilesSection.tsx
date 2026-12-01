import { useKeyboard } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import type { Theme } from "../../../design-system/tokens"
import {
  dirsWithChanges,
  flattenTree,
  parentPath,
  type FileRow,
  type FileStatus,
} from "../../../features/sidebar/file-tree"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import { countStatuses } from "../../../features/sidebar/visual"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"
import { useFileSnapshot } from "./use-file-snapshot"

/** Columns after the name: a space and the one-character change marker. */
const MARKER_COLUMNS = 2
const INDENT_PER_LEVEL = 2
const WHEEL_STEP_ROWS = 3

const STATUS_MARK: Record<FileStatus, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  untracked: "?",
  conflicted: "!",
}

/** Order and wording of the change summary above the tree. */
const SUMMARY_ORDER: readonly FileStatus[] = ["conflicted", "modified", "added", "deleted", "untracked"]
const SUMMARY_LABEL: Record<FileStatus, string> = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  untracked: "new",
  conflicted: "conflict",
}

const statusColor = (status: FileStatus, theme: Theme): string =>
  ({
    modified: theme.warning,
    added: theme.success,
    deleted: theme.error,
    untracked: theme.info,
    conflicted: theme.error,
  })[status]

export function FilesSection({
  cwd,
  refreshKey,
  working,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
  onInsert,
}: {
  cwd: string
  /** Changes when a tool call finishes, which is when files may have changed. */
  refreshKey: number
  /** A turn, a subagent or QA is running: the tree is re-read more often. */
  working: boolean
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
  /** Enter on a file: put a reference to it in the composer. */
  onInsert: (path: string) => void
}) {
  const { theme } = useTheme()
  const { snapshot, error, reload } = useFileSnapshot(cwd, refreshKey, working)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [cursorPath, setCursorPath] = useState<string | null>(null)
  const seeded = useRef(false)

  // Open the directories holding changes once, on the first load; after that the user's folds win.
  useEffect(() => {
    if (!snapshot || seeded.current) return
    seeded.current = true
    setExpanded(dirsWithChanges(snapshot.root))
  }, [snapshot])

  const list: FileRow[] = useMemo(
    () => (snapshot ? flattenTree(snapshot.root, expanded) : []),
    [snapshot, expanded],
  )
  const found = list.findIndex((r) => r.node.path === cursorPath)
  const cursor = Math.max(0, found)
  const current = list[cursor]

  const footer = snapshot?.note
  const capacity = Math.max(1, rows - 1 - (footer ? 1 : 0))

  const moveTo = (index: number) => {
    const target = list[Math.min(list.length - 1, Math.max(0, index))]
    if (target) setCursorPath(target.node.path)
  }
  const toggle = (path: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (open) next.add(path)
      else next.delete(path)
      return next
    })
  const activate = (row: FileRow) => {
    if (row.node.kind === "dir") toggle(row.node.path, !row.open)
    else onInsert(row.node.path)
  }

  useKeyboard((key) => {
    if (!active || collapsed || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") return moveTo(cursor + 1)
    if (key.name === "up" || key.sequence === "k") return moveTo(cursor - 1)
    if (key.sequence === "r") return reload()
    if (!current) return
    if (key.name === "right" || key.sequence === "l") {
      if (current.node.kind === "dir" && !current.open) toggle(current.node.path, true)
      return
    }
    if (key.name === "left" || key.sequence === "h") {
      if (current.node.kind === "dir" && current.open) return toggle(current.node.path, false)
      const parent = parentPath(current.node.path)
      if (parent) setCursorPath(parent)
      return
    }
    if (key.name === "return" || key.name === "space") return activate(current)
  })

  const nameWidth = Math.max(1, width - BODY_INDENT - MARKER_COLUMNS)
  const counts = useMemo(() => (snapshot ? countStatuses(snapshot.root) : undefined), [snapshot])
  const summary = counts
    ? SUMMARY_ORDER.filter((s) => counts[s] > 0).map((s) => ({
        text: `${counts[s]} ${SUMMARY_LABEL[s]}`,
        color: statusColor(s, theme),
      }))
    : []
  const changed = counts ? SUMMARY_ORDER.reduce((sum, s) => sum + counts[s], 0) : 0
  const total = snapshot ? `${snapshot.files}${snapshot.truncated ? "+" : ""}` : undefined
  const meta = total === undefined ? undefined : changed > 0 ? `${changed} changed · ${total}` : total
  const listCapacity = Math.max(1, capacity - (summary.length ? 1 : 0))
  const listStart = windowStart(list.length, cursor, listCapacity)

  return (
    <Section
      title="Files"
      meta={meta}
      metaColor={changed > 0 ? theme.warning : undefined}
      rows={rows}
      width={width}
      active={active}
      onSelect={onSelect}
      collapsed={collapsed}
      onToggle={onToggle}
    >
      <box
        flexDirection="column"
        flexShrink={0}
        onMouseScroll={(e) => {
          if (!e.scroll) return
          moveTo(cursor + (e.scroll.direction === "up" ? -WHEEL_STEP_ROWS : WHEEL_STEP_ROWS))
        }}
      >
        {summary.length ? (
          <box height={1} flexShrink={0} paddingLeft={BODY_INDENT}>
            <text wrapMode="none">
              {summary.map((piece, i) => (
                <span key={piece.text} fg={piece.color}>
                  {`${i ? " · " : ""}${piece.text}`}
                </span>
              ))}
            </text>
          </box>
        ) : null}
        {error ? (
          <text fg={theme.error} wrapMode="none">
            {clipText(`Could not read files: ${error}`, width)}
          </text>
        ) : !snapshot ? (
          <text fg={theme.subtle} wrapMode="none">
            {" Reading files…"}
          </text>
        ) : list.length === 0 ? (
          <text fg={theme.subtle} wrapMode="none">
            {" No files"}
          </text>
        ) : (
          list.slice(listStart, listStart + listCapacity).map((row, i) => {
            const index = listStart + i
            const { node } = row
            const isDir = node.kind === "dir"
            const indent = " ".repeat(row.depth * INDENT_PER_LEVEL)
            const chevron = isDir ? (row.open ? "▾ " : "▸ ") : "  "
            const name = clipText(
              `${node.name}${isDir ? "/" : ""}`,
              Math.max(1, nameWidth - indent.length - 2),
            )
            const nameColor = node.status
              ? statusColor(node.status, theme)
              : isDir
                ? theme.fg
                : node.name.startsWith(".")
                  ? theme.subtle
                  : theme.muted
            const marker = isDir
              ? !row.open && node.changed > 0
                ? { text: "●", color: theme.warning }
                : undefined
              : node.status
                ? { text: STATUS_MARK[node.status], color: statusColor(node.status, theme) }
                : undefined
            return (
              <Row
                key={node.path}
                selected={active && index === cursor}
                onClick={() => {
                  onSelect()
                  if (index === cursor) activate(row)
                  else setCursorPath(node.path)
                }}
              >
                <text flexGrow={1} wrapMode="none">
                  <span fg={theme.subtle}>{indent}</span>
                  <span fg={theme.subtle}>{chevron}</span>
                  {isDir ? (
                    <span fg={nameColor}>
                      <strong>{name}</strong>
                    </span>
                  ) : (
                    <span fg={nameColor}>{name}</span>
                  )}
                </text>
                <text width={MARKER_COLUMNS} fg={marker?.color} wrapMode="none">
                  {marker ? ` ${marker.text}` : ""}
                </text>
              </Row>
            )
          })
        )}
        {footer ? (
          <text fg={theme.warning} wrapMode="none">
            {clipText(footer, width)}
          </text>
        ) : null}
      </box>
    </Section>
  )
}

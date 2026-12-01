import { useMemo } from "react"
import { countDiffRows, gutterDigits, parseDiffRows, type DiffRow } from "../../features/git/diff-rows"
import { clipText } from "../../features/sidebar/layout"
import { useTheme } from "../theme-context"

/** The sign column and the space after it. */
const SIGN_COLUMNS = 2
/** Space between the two line-number columns, and after them. */
const GUTTER_GAP = 1

const SIGN: Record<"add" | "del" | "context", string> = { add: "+", del: "−", context: " " }

/** Parses a unified diff once per text. */
export function useDiffRows(lines: readonly string[] | string | undefined) {
  return useMemo(() => {
    const list = typeof lines === "string" ? lines.split("\n") : (lines ?? [])
    const rows = parseDiffRows(list)
    return { rows, ...countDiffRows(rows), digits: gutterDigits(rows) }
  }, [lines])
}

/**
 * A unified diff as a code review shows it: old and new line numbers in a dim gutter, a coloured
 * sign, the line with its indentation kept, and a tinted band across added and removed lines.
 * Hunks open with a thin rule naming the first line and the enclosing context. Lines longer than
 * the view are cut, never wrapped, so the columns stay aligned.
 */
export function DiffView({
  rows,
  digits,
  width,
  height,
  offset = 0,
}: {
  rows: readonly DiffRow[]
  digits: number
  width: number
  /** Rows to show; undefined shows them all. */
  height?: number
  offset?: number
}) {
  const { theme } = useTheme()
  const gutter = digits * 2 + GUTTER_GAP * 2
  const textWidth = Math.max(1, width - gutter - SIGN_COLUMNS)
  const shown = height === undefined ? rows : rows.slice(offset, offset + height)
  const number = (n: number | undefined) => (n === undefined ? "" : String(n)).padStart(digits)

  return (
    <box flexDirection="column" flexShrink={0}>
      {shown.map((row, i) => {
        if (row.kind === "hunk") {
          const label = ` ${row.newStart}${row.context ? ` · ${row.context}` : ""} `
          const rule = "─".repeat(Math.max(0, width - label.length - 2))
          return (
            <text key={i} fg={theme.info} wrapMode="none">
              <span fg={theme.border}>{"──"}</span>
              {clipText(label, Math.max(0, width - 2))}
              <span fg={theme.border}>{rule}</span>
            </text>
          )
        }
        if (row.kind === "note")
          return (
            <text key={i} fg={theme.subtle} wrapMode="none">
              {clipText(row.text, width)}
            </text>
          )
        const tint = row.kind === "add" ? theme.diffAddBg : row.kind === "del" ? theme.diffDelBg : undefined
        const signColor =
          row.kind === "add" ? theme.diffAdd : row.kind === "del" ? theme.diffDel : theme.subtle
        const text = clipText(row.text, textWidth)
        return (
          <box key={i} flexDirection="row" height={1} flexShrink={0} backgroundColor={tint}>
            <text width={gutter} fg={theme.subtle} wrapMode="none">
              {`${number(row.oldNo)}${" ".repeat(GUTTER_GAP)}${number(row.newNo)}${" ".repeat(GUTTER_GAP)}`}
            </text>
            <text width={SIGN_COLUMNS} fg={signColor} wrapMode="none">
              {SIGN[row.kind]}
            </text>
            <text flexGrow={1} fg={row.kind === "context" ? theme.muted : theme.fg} wrapMode="none">
              {text || " "}
            </text>
          </box>
        )
      })}
    </box>
  )
}

import type { ReactNode } from "react"
import { clipText } from "../../../features/sidebar/layout"
import { useTheme } from "../../theme-context"

/** Columns a body row spends on its cursor bar. */
export const BODY_INDENT = 1
const RULE = "─"

/**
 * A sidebar section: an uppercase title, a hairline rule to the edge and an optional count on the
 * right, over a clipped body. The section that has the keyboard shows its title and rule brighter.
 */
export function Section({
  title,
  meta,
  metaColor,
  rows,
  width,
  active,
  onSelect,
  children,
}: {
  title: string
  meta?: string
  metaColor?: string
  /** Rows the section may use, header included. */
  rows: number
  width: number
  /** The sidebar has focus and this is the section keys go to. */
  active: boolean
  onSelect: () => void
  children: ReactNode
}) {
  const { theme } = useTheme()
  // The section with the keyboard is marked by shape as well as brightness, so it reads in `mono` too.
  const label = `${active ? "› " : ""}${title.toUpperCase()}`
  const note = meta ? clipText(meta, Math.max(0, width - label.length - 3)) : ""
  const ruleWidth = Math.max(0, width - label.length - (note ? note.length + 2 : 0) - 1)
  return (
    <box flexDirection="column" height={rows} flexShrink={0} overflow="hidden">
      <box flexDirection="row" height={1} flexShrink={0} onMouseDown={onSelect}>
        <text fg={active ? theme.fg : theme.muted} wrapMode="none">
          <strong>{label}</strong>
        </text>
        <text fg={active ? theme.borderStrong : theme.border} wrapMode="none">
          {` ${RULE.repeat(ruleWidth)}`}
        </text>
        {note ? (
          <text fg={metaColor ?? theme.subtle} wrapMode="none">
            {` ${note}`}
          </text>
        ) : null}
      </box>
      {children}
    </box>
  )
}

/** A body row; the cursor row gets a selection band and an accent bar only while its section has the keyboard. */
export function Row({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick?: () => void
  children: ReactNode
}) {
  const { theme } = useTheme()
  return (
    <box
      flexDirection="row"
      flexShrink={0}
      backgroundColor={selected ? theme.selection : undefined}
      onMouseDown={onClick}
    >
      <text width={BODY_INDENT} fg={theme.accent} wrapMode="none">
        {selected ? "▎" : " "}
      </text>
      {children}
    </box>
  )
}

/** A horizontal gauge: filled cells in `color`, the rest as a dim track. */
export function Meter({ filled, empty, color }: { filled: number; empty: number; color: string }) {
  const { theme } = useTheme()
  return (
    <text wrapMode="none">
      <span fg={color}>{"━".repeat(filled)}</span>
      <span fg={theme.borderStrong}>{"─".repeat(empty)}</span>
    </text>
  )
}

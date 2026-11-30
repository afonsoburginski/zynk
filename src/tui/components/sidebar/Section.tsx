import type { ReactNode } from "react"
import { useTheme } from "../../theme-context"

/** Columns a body row spends on its cursor marker, which also aligns it under the section title. */
export const BODY_INDENT = 2

/** A sidebar section: a one-row header (title, optional right-aligned note) over a clipped body. */
export function Section({
  title,
  meta,
  rows,
  active,
  onSelect,
  children,
}: {
  title: string
  meta?: string
  /** Rows the section may use, header included. */
  rows: number
  /** The sidebar has focus and this is the section keys go to. */
  active: boolean
  onSelect: () => void
  children: ReactNode
}) {
  const { theme } = useTheme()
  return (
    <box flexDirection="column" height={rows} flexShrink={0} overflow="hidden">
      <box flexDirection="row" height={1} flexShrink={0} onMouseDown={onSelect}>
        <text width={2} fg={theme.accent} wrapMode="none">
          {active ? "▸" : " "}
        </text>
        <text flexGrow={1} fg={active ? theme.fg : theme.muted} wrapMode="none">
          <strong>{title}</strong>
        </text>
        {meta ? (
          <text fg={theme.subtle} wrapMode="none">
            {meta}
          </text>
        ) : null}
      </box>
      {children}
    </box>
  )
}

/** A body row; the cursor row is highlighted and marked `→` only while its section has the keyboard. */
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
        {selected ? "→" : " "}
      </text>
      {children}
    </box>
  )
}

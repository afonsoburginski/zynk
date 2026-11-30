import { useKeyboard } from "@opentui/react"
import { useState } from "react"
import { clipText } from "../../../features/sidebar/layout"
import type { SidebarLink, SidebarLinkId } from "../../../features/sidebar/links"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

const KEY_COLUMN = 2

/**
 * Shortcuts to the existing views. Each row opens a view that already exists (or moves to a
 * section of this sidebar); nothing here re-implements them.
 */
export function LinksSection({
  links,
  rows,
  width,
  active,
  onSelect,
  onActivate,
}: {
  links: SidebarLink[]
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  onActivate: (id: SidebarLinkId) => void
}) {
  const { theme } = useTheme()
  const [cursor, setCursor] = useState(0)
  const current = Math.min(cursor, Math.max(0, links.length - 1))

  useKeyboard((key) => {
    if (!active || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") setCursor(Math.min(links.length - 1, current + 1))
    else if (key.name === "up" || key.sequence === "k") setCursor(Math.max(0, current - 1))
    else if (key.name === "return" || key.name === "space") {
      const link = links[current]
      if (link) onActivate(link.id)
    }
  })

  const shortcutWidth = Math.max(...links.map((l) => l.shortcut.length), 0)
  const labelWidth = Math.max(1, width - BODY_INDENT - KEY_COLUMN - shortcutWidth - 1)
  return (
    <Section title="Links" rows={rows} active={active} onSelect={onSelect}>
      {links.slice(0, Math.max(0, rows - 1)).map((link, index) => (
        <Row
          key={link.id}
          selected={active && index === current}
          onClick={() => {
            onSelect()
            setCursor(index)
            onActivate(link.id)
          }}
        >
          <text width={KEY_COLUMN} fg={theme.accent} wrapMode="none">
            {link.key}
          </text>
          <text flexGrow={1} fg={theme.fg} wrapMode="none">
            {clipText(link.label, labelWidth)}
          </text>
          <text fg={theme.subtle} wrapMode="none">
            {link.shortcut}
          </text>
        </Row>
      ))}
    </Section>
  )
}

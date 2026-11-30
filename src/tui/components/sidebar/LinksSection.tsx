import type { SidebarLink, SidebarLinkId } from "../../../features/sidebar/links"
import { useTheme } from "../../theme-context"

/** Columns between two chips. */
const CHIP_GAP = 2

/**
 * Shortcuts to the existing views as a row of key chips at the foot of the sidebar. Each opens a
 * view that already exists (or moves to a section of this sidebar); nothing here re-implements them.
 * The keys work while the sidebar has the keyboard; a click works any time.
 */
export function LinksDock({
  links,
  width,
  onActivate,
}: {
  links: SidebarLink[]
  width: number
  onActivate: (id: SidebarLinkId) => void
}) {
  const { theme } = useTheme()
  // Drop chips from the end rather than clipping one in half: ` w ` + ` label`.
  let used = 0
  const fitting = links.filter((link) => {
    const size = link.key.length + 2 + 1 + link.short.length
    const next = used + (used ? CHIP_GAP : 0) + size
    if (next > width) return false
    used = next
    return true
  })
  return (
    <box flexDirection="row" height={1} flexShrink={0} gap={CHIP_GAP}>
      {fitting.map((link) => (
        <box key={link.id} flexDirection="row" flexShrink={0} onMouseDown={() => onActivate(link.id)}>
          <text bg={theme.elevated} fg={theme.accent} wrapMode="none">
            <strong>{` ${link.key} `}</strong>
          </text>
          <text fg={theme.muted} wrapMode="none">
            {` ${link.short}`}
          </text>
        </box>
      ))}
    </box>
  )
}

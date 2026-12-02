import { useKeyboard } from "@opentui/react"
import { APP_COMMANDS, RUNTIME_PREFIX } from "../../features/commands/registry"
import { useTheme } from "../theme-context"

export const SHORTCUTS: [string, string][] = [
  ["enter", "Send message"],
  ["shift+enter / ctrl+j", "New line"],
  ["↑ / ↓", "Prompt history (at start/end of input)"],
  ["/", "Commands; tab completes"],
  ["@", "Reference a file or directory"],
  ["esc", "Interrupt the running turn / close panel"],
  ["ctrl+k", "Command palette"],
  ["ctrl+w", "Workflow: plan, timeline, subagents"],
  ["ctrl+b", "Show or hide the sidebar"],
  ["ctrl+l", "Focus the sidebar (tab sections, esc back to the input)"],
  ["ctrl+r", "Show or hide the session history (left panel)"],
  ["ctrl+o", "Expand or collapse all tool output"],
  ["ctrl+t", "Select tool rows (↑↓ move, enter toggles)"],
  ["pgup / pgdn", "Scroll transcript"],
  ["ctrl+end", "Jump to latest"],
  ["ctrl+c ×2", "Quit"],
]

export function HelpOverlay({ width, onClose }: { width: number; onClose: () => void }) {
  const { theme } = useTheme()
  useKeyboard((key) => {
    key.preventDefault()
    if (key.name === "escape" || key.name === "q" || key.name === "return" || key.sequence === "?") onClose()
  })
  const panelWidth = Math.min(84, width - 6)
  return (
    <box
      position="absolute"
      top={1}
      left={Math.max(0, Math.floor((width - panelWidth) / 2))}
      width={panelWidth}
      flexDirection="column"
      backgroundColor={theme.elevated}
      border
      borderStyle="rounded"
      borderColor={theme.borderStrong}
      paddingLeft={2}
      paddingRight={2}
      paddingBottom={1}
      zIndex={10}
    >
      <text fg={theme.fg}>Keyboard</text>
      {SHORTCUTS.map(([keys, label]) => (
        <box key={keys} flexDirection="row">
          <text width={24} fg={theme.accent}>
            {keys}
          </text>
          <text fg={theme.muted}>{label}</text>
        </box>
      ))}
      <text fg={theme.fg} marginTop={1}>
        Application commands
      </text>
      {APP_COMMANDS.map((c) => (
        <box key={c.id} flexDirection="row">
          <text width={24} fg={theme.accent}>
            /{c.name}
          </text>
          <text fg={theme.muted}>{c.description}</text>
        </box>
      ))}
      <text fg={theme.subtle} marginTop={1}>
        Other / commands come from Hermes (skills included). Use /{RUNTIME_PREFIX}name when a name collides.
      </text>
    </box>
  )
}

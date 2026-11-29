import { useKeyboard } from "@opentui/react"
import { useMemo, useState } from "react"
import { fuzzyScore } from "../../features/commands/registry"
import { KeyHints, truncate } from "../../design-system/components/primitives"
import { useTheme } from "../theme-context"

export interface ListItem<T> {
  id: string
  label: string
  detail?: string
  hint?: string
  group?: string
  value: T
}

export interface ListOverlayProps<T> {
  title: string
  items: ListItem<T>[]
  onSelect: (item: ListItem<T>) => void
  onClose: () => void
  width: number
  height: number
  placeholder?: string
  emptyText?: string
  loading?: boolean
}

/**
 * Shared searchable list used by the command palette, session picker and theme picker.
 * Typing filters, arrows move, Enter selects, Esc closes. Rendered as a centered panel.
 */
export function ListOverlay<T>(props: ListOverlayProps<T>) {
  const { theme } = useTheme()
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)

  const filtered = useMemo(() => {
    if (!query) return props.items
    return props.items
      .map((item) => ({
        item,
        score: fuzzyScore(query, item.label) ?? (fuzzyScore(query, item.detail ?? "") ?? -1e9) - 200,
      }))
      .filter((x) => x.score > -1e8)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item)
  }, [query, props.items])

  const panelWidth = Math.min(90, Math.max(40, props.width - 8))
  const rows = Math.max(3, Math.min(16, props.height - 10))
  const clamped = Math.min(index, Math.max(0, filtered.length - 1))
  const start = Math.max(0, Math.min(clamped - rows + 1, filtered.length - rows))
  const visible = filtered.slice(start, start + rows)

  useKeyboard((key) => {
    if (key.name === "escape") {
      key.preventDefault()
      props.onClose()
    } else if (key.name === "down" || (key.ctrl && key.name === "n")) {
      key.preventDefault()
      setIndex((i) => Math.min(filtered.length - 1, i + 1))
    } else if (key.name === "up" || (key.ctrl && key.name === "p")) {
      key.preventDefault()
      setIndex((i) => Math.max(0, i - 1))
    } else if (key.name === "pagedown") {
      setIndex((i) => Math.min(filtered.length - 1, i + rows))
    } else if (key.name === "pageup") {
      setIndex((i) => Math.max(0, i - rows))
    } else if (key.name === "return") {
      key.preventDefault()
      const item = filtered[clamped]
      if (item) props.onSelect(item)
    }
  })

  return (
    <box
      position="absolute"
      top={2}
      left={Math.max(0, Math.floor((props.width - panelWidth) / 2))}
      width={panelWidth}
      flexDirection="column"
      backgroundColor={theme.elevated}
      border
      borderStyle="rounded"
      borderColor={theme.borderStrong}
      paddingLeft={1}
      paddingRight={1}
      zIndex={10}
    >
      <text fg={theme.muted}>{props.title}</text>
      <box flexDirection="row" marginTop={1}>
        <text fg={theme.accent}>› </text>
        <input
          focused
          flexGrow={1}
          value={query}
          placeholder={props.placeholder ?? "Search"}
          placeholderColor={theme.subtle}
          textColor={theme.fg}
          backgroundColor={theme.elevated}
          focusedBackgroundColor={theme.elevated}
          onInput={(v: string) => {
            setQuery(v)
            setIndex(0)
          }}
        />
      </box>
      <box flexDirection="column" marginTop={1} height={rows}>
        {props.loading ? (
          <text fg={theme.subtle}>Loading…</text>
        ) : visible.length === 0 ? (
          <text fg={theme.subtle}>{props.emptyText ?? "No matches"}</text>
        ) : (
          visible.map((item, i) => {
            const active = start + i === clamped
            const labelW = Math.min(36, Math.floor(panelWidth * 0.4))
            return (
              <box key={item.id} flexDirection="row" backgroundColor={active ? theme.selection : undefined}>
                <text width={labelW} fg={active ? theme.fg : theme.fg}>
                  {truncate(item.label, labelW - 1)}
                </text>
                <text flexGrow={1} fg={theme.muted}>
                  {truncate(item.detail ?? "", panelWidth - labelW - (item.hint ? item.hint.length + 6 : 4))}
                </text>
                {item.hint ? <text fg={theme.subtle}>{item.hint}</text> : null}
              </box>
            )
          })
        )}
      </box>
      <box marginTop={1}>
        <KeyHints
          hints={[
            ["↑↓", "move"],
            ["enter", "select"],
            ["esc", "close"],
          ]}
        />
      </box>
    </box>
  )
}

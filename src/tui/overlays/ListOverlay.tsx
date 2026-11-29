import { useKeyboard } from "@opentui/react"
import { useMemo, useState } from "react"
import { matchScore } from "../../features/commands/registry"
import { truncate } from "../../design-system/components/primitives"
import { useTheme } from "../theme-context"

export interface ListItem<T> {
  id: string
  label: string
  detail?: string
  hint?: string
  /** Consecutive items with the same group render under one section header. */
  group?: string
  /** Shown but not selectable (e.g. a provider without credentials). */
  disabled?: boolean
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
  footer?: string
  initialId?: string
}

type Row<T> = { kind: "header"; label: string } | { kind: "item"; item: ListItem<T>; index: number }

/**
 * Shared searchable list: command palette, sessions, themes and the Hermes pickers (models,
 * toolsets, plugins, skills). Typing filters across label, detail and group; arrows skip disabled
 * items; Enter selects; Esc closes.
 */
export function ListOverlay<T>(props: ListOverlayProps<T>) {
  const { theme } = useTheme()
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      props.items.findIndex((i) => i.id === props.initialId),
    ),
  )

  const filtered = useMemo(() => {
    if (!query) return props.items
    return props.items
      .map((item) => {
        return { item, score: matchScore(query, item.label, item.group, item.detail) }
      })
      .filter((x): x is { item: ListItem<T>; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item)
  }, [query, props.items])

  const panelWidth = Math.min(100, Math.max(44, props.width - 8))
  const capacity = Math.max(4, Math.min(18, props.height - 12))
  const clamped = Math.min(index, Math.max(0, filtered.length - 1))

  // Headers only make sense in the unfiltered, grouped order.
  const rows: Row<T>[] = []
  let lastGroup: string | undefined
  filtered.forEach((item, i) => {
    if (!query && item.group && item.group !== lastGroup) rows.push({ kind: "header", label: item.group })
    lastGroup = item.group
    rows.push({ kind: "item", item, index: i })
  })
  const activeRow = rows.findIndex((r) => r.kind === "item" && r.index === clamped)
  const start = Math.max(0, Math.min(activeRow - Math.floor(capacity / 2), rows.length - capacity))
  const visible = rows.slice(start, start + capacity)

  const move = (delta: number) =>
    setIndex((i) => {
      let next = Math.min(filtered.length - 1, Math.max(0, i + delta))
      while (
        filtered[next]?.disabled &&
        next + Math.sign(delta) >= 0 &&
        next + Math.sign(delta) < filtered.length
      ) {
        next += Math.sign(delta)
      }
      return filtered[next]?.disabled ? i : next
    })

  useKeyboard((key) => {
    if (key.name === "escape") {
      key.preventDefault()
      props.onClose()
    } else if (key.name === "down" || (key.ctrl && key.name === "n")) {
      key.preventDefault()
      move(1)
    } else if (key.name === "up" || (key.ctrl && key.name === "p")) {
      key.preventDefault()
      move(-1)
    } else if (key.name === "pagedown") {
      move(capacity)
    } else if (key.name === "pageup") {
      move(-capacity)
    } else if (key.name === "return") {
      key.preventDefault()
      const item = filtered[clamped]
      if (item && !item.disabled) props.onSelect(item)
    }
  })

  const labelW = Math.min(40, Math.floor(panelWidth * 0.42))
  const enabledCount = filtered.filter((i) => !i.disabled).length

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
        paddingLeft={2}
        paddingRight={2}
        paddingTop={1}
        paddingBottom={1}
        zIndex={10}
      >
        <box flexDirection="row">
          <text flexGrow={1} fg={theme.fg}>
            <strong>{props.title}</strong>
          </text>
          <text fg={theme.subtle}>
            {props.loading ? "" : `${enabledCount} ${enabledCount === 1 ? "item" : "items"}`}
          </text>
        </box>
        <box flexDirection="row" marginTop={1} border={["bottom"]} borderColor={theme.border}>
          <text fg={theme.accent}>{"→ "}</text>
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
        <box
          flexDirection="column"
          marginTop={1}
          height={capacity}
          onMouseScroll={(e) => {
            if (!e.scroll) return
            move(e.scroll.direction === "up" ? -Math.max(1, e.scroll.delta) : Math.max(1, e.scroll.delta))
          }}
        >
          {props.loading ? (
            <text fg={theme.subtle}>Loading…</text>
          ) : visible.length === 0 ? (
            <text fg={theme.subtle}>{props.emptyText ?? "No matches"}</text>
          ) : (
            visible.map((row, i) => {
              if (row.kind === "header") {
                return (
                  <text key={`h-${row.label}-${i}`} fg={theme.subtle}>
                    {truncate(row.label.toUpperCase(), panelWidth - 6)}
                  </text>
                )
              }
              const { item } = row
              const active = row.index === clamped
              const fg = item.disabled ? theme.subtle : active ? theme.fg : theme.muted
              return (
                <box
                  key={item.id}
                  flexDirection="row"
                  backgroundColor={active ? theme.selection : undefined}
                  onMouseDown={() => {
                    if (item.disabled) return
                    // First click highlights; clicking the highlighted row selects it.
                    if (active) props.onSelect(item)
                    else setIndex(row.index)
                  }}
                >
                  <text width={2} fg={theme.accent}>
                    {active ? "→" : " "}
                  </text>
                  <text width={labelW} fg={fg}>
                    {active ? (
                      <strong>{truncate(item.label, labelW - 1)}</strong>
                    ) : (
                      truncate(item.label, labelW - 1)
                    )}
                  </text>
                  <text flexGrow={1} fg={item.disabled ? theme.subtle : theme.muted}>
                    {truncate(
                      item.detail ?? "",
                      panelWidth - labelW - (item.hint ? item.hint.length + 8 : 6),
                    )}
                  </text>
                  {item.hint ? (
                    <text fg={item.hint === "current" ? theme.success : theme.subtle}>{item.hint}</text>
                  ) : null}
                </box>
              )
            })
          )}
        </box>
        <box flexDirection="row" marginTop={1}>
          <text flexGrow={1} fg={theme.subtle}>
            {props.footer ? truncate(props.footer, panelWidth - 30) : ""}
          </text>
          <text fg={theme.subtle}>↑↓/scroll move · enter/click select · esc close</text>
        </box>
      </box>
    </box>
  )
}

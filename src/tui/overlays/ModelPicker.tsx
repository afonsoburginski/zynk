import { useKeyboard } from "@opentui/react"
import { useMemo, useState } from "react"
import { truncate } from "../../design-system/components/primitives"
import { matchScore } from "../../features/commands/registry"
import type { ModelPickerSpec, PickerModel } from "../../features/commands/hermes-client"
import { useTheme } from "../theme-context"

type Pane = "providers" | "models"
type Match = { model: PickerModel; provider: string; providerName: string }

function windowed<T>(items: T[], cursor: number, size: number): { start: number; rows: T[] } {
  const start = Math.max(0, Math.min(cursor - Math.floor(size / 2), items.length - size))
  return { start, rows: items.slice(start, start + size) }
}

/**
 * Two-pane model picker: connected providers on the left, the selected provider's models on the
 * right with capability badges. Typing searches every connected provider at once.
 */
export function ModelPicker({
  spec,
  width,
  height,
  onClose,
}: {
  spec: ModelPickerSpec
  width: number
  height: number
  onClose: () => void
}) {
  const { theme } = useTheme()
  const ready = spec.providers.filter((p) => p.authenticated && p.models.length > 0)
  const offline = spec.providers.filter((p) => !p.authenticated || p.models.length === 0)
  const initialProvider = Math.max(
    0,
    ready.findIndex((p) => p.slug === spec.current.provider),
  )
  const [providerIdx, setProviderIdx] = useState(initialProvider)
  const [modelIdx, setModelIdx] = useState(() =>
    Math.max(0, ready[initialProvider]?.models.findIndex((m) => m.id === spec.current.model) ?? 0),
  )
  const [pane, setPane] = useState<Pane>("models")
  const [query, setQuery] = useState("")
  const [global, setGlobal] = useState(false)

  const provider = ready[providerIdx]
  const matches: Match[] = useMemo(() => {
    if (!query) return []
    const out: (Match & { score: number })[] = []
    for (const p of ready) {
      for (const m of p.models) {
        const score = matchScore(query, m.id, p.name, p.slug)
        if (score !== null) out.push({ model: m, provider: p.slug, providerName: p.name, score })
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 200)
  }, [query, spec])

  const searching = query.length > 0
  const models: Match[] = searching
    ? matches
    : (provider?.models ?? []).map((m) => ({
        model: m,
        provider: provider!.slug,
        providerName: provider!.name,
      }))
  const clampedModel = Math.min(modelIdx, Math.max(0, models.length - 1))

  const panelWidth = Math.min(116, Math.max(60, width - 6))
  const bodyRows = Math.max(6, Math.min(20, height - 12))
  const leftWidth = 26
  const rightWidth = panelWidth - leftWidth - 7

  const choose = (m: Match | undefined) => {
    if (!m) return
    onClose()
    void spec.onSwitch(m.model.id, m.provider, global)
  }
  const moveProvider = (d: number) => {
    setProviderIdx((i) => Math.min(ready.length - 1, Math.max(0, i + d)))
    setModelIdx(0)
  }
  const moveModel = (d: number) => setModelIdx((i) => Math.min(models.length - 1, Math.max(0, i + d)))

  useKeyboard((key) => {
    if (key.name === "escape") {
      key.preventDefault()
      if (searching) setQuery("")
      else onClose()
    } else if (key.ctrl && key.name === "g") {
      key.preventDefault()
      setGlobal((g) => !g)
    } else if (key.name === "tab" || key.name === "left" || key.name === "right") {
      if (searching) return
      key.preventDefault()
      setPane((p) =>
        key.name === "left"
          ? "providers"
          : key.name === "right"
            ? "models"
            : p === "models"
              ? "providers"
              : "models",
      )
    } else if (key.name === "down" || key.name === "up") {
      key.preventDefault()
      const d = key.name === "down" ? 1 : -1
      if (pane === "providers" && !searching) moveProvider(d)
      else moveModel(d)
    } else if (key.name === "pagedown" || key.name === "pageup") {
      const d = key.name === "pagedown" ? bodyRows : -bodyRows
      if (pane === "providers" && !searching) moveProvider(d)
      else moveModel(d)
    } else if (key.name === "return") {
      key.preventDefault()
      if (pane === "providers" && !searching) setPane("models")
      else choose(models[clampedModel])
    }
  })

  const providerRows = windowed(
    ready,
    providerIdx,
    Math.max(3, bodyRows - Math.min(4, offline.length ? 2 : 0)),
  )
  const modelRows = windowed(models, clampedModel, bodyRows)
  const paneColor = (p: Pane) => (pane === p && !searching ? theme.borderStrong : theme.border)

  const badges = (m: PickerModel, current: boolean) => (
    <>
      {m.reasoning ? <span fg={theme.muted}>{"  reasoning"}</span> : null}
      {m.fast ? <span fg={theme.muted}>{"  fast"}</span> : null}
      {m.featured ? <span fg={theme.warning}>{"  ★"}</span> : null}
      {current ? <span fg={theme.success}>{"  ● current"}</span> : null}
    </>
  )

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={width}
      height={height}
      zIndex={9}
      backgroundColor={theme.bg}
    >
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
        paddingTop={1}
        paddingBottom={1}
      >
        <box flexDirection="row">
          <text flexGrow={1} fg={theme.fg}>
            <strong>Select model</strong>
          </text>
          <text fg={theme.subtle}>
            {"current  "}
            <span fg={theme.fg}>{spec.current.model}</span>
            <span fg={theme.subtle}>{`  ${spec.current.provider}`}</span>
          </text>
        </box>
        <box flexDirection="row" marginTop={1} border={["bottom"]} borderColor={theme.border}>
          <text fg={theme.accent}>{"→ "}</text>
          <input
            focused
            flexGrow={1}
            value={query}
            placeholder="Search all connected providers"
            placeholderColor={theme.subtle}
            textColor={theme.fg}
            backgroundColor={theme.elevated}
            focusedBackgroundColor={theme.elevated}
            onInput={(v: string) => {
              setQuery(v)
              setModelIdx(0)
            }}
          />
        </box>

        <box flexDirection="row" marginTop={1} gap={1} height={bodyRows + 2}>
          <box
            flexDirection="column"
            width={leftWidth}
            border
            borderStyle="rounded"
            borderColor={paneColor("providers")}
            paddingLeft={1}
            paddingRight={1}
            onMouseScroll={(e) =>
              !searching && e.scroll && moveProvider(e.scroll.direction === "up" ? -1 : 1)
            }
          >
            {providerRows.rows.map((p, i) => {
              const idx = providerRows.start + i
              const active = idx === providerIdx
              return (
                <box
                  key={p.slug}
                  flexDirection="row"
                  backgroundColor={active ? theme.selection : undefined}
                  onMouseDown={() => {
                    setProviderIdx(idx)
                    setModelIdx(0)
                    setPane("models")
                    setQuery("")
                  }}
                >
                  <text width={2} fg={p.slug === spec.current.provider ? theme.success : theme.subtle}>
                    {p.slug === spec.current.provider ? "●" : "·"}
                  </text>
                  <text flexGrow={1} fg={active ? theme.fg : theme.muted}>
                    {active && !searching ? (
                      <strong>{truncate(p.name, leftWidth - 10)}</strong>
                    ) : (
                      truncate(p.name, leftWidth - 10)
                    )}
                  </text>
                  <text fg={theme.subtle}>{String(p.models.length)}</text>
                </box>
              )
            })}
            {offline.length ? (
              <text fg={theme.subtle} marginTop={1}>
                {`+${offline.length} not connected`}
              </text>
            ) : null}
          </box>

          <box
            flexDirection="column"
            flexGrow={1}
            border
            borderStyle="rounded"
            borderColor={paneColor("models")}
            paddingLeft={1}
            paddingRight={1}
            onMouseScroll={(e) =>
              e.scroll && moveModel(e.scroll.direction === "up" ? -e.scroll.delta || -1 : e.scroll.delta || 1)
            }
          >
            {models.length === 0 ? (
              <text fg={theme.subtle}>
                {searching ? "No models match" : "No models reported for this provider"}
              </text>
            ) : (
              modelRows.rows.map((m, i) => {
                const idx = modelRows.start + i
                const active = idx === clampedModel
                const current = m.model.id === spec.current.model && m.provider === spec.current.provider
                const tagWidth = searching ? 14 : 0
                return (
                  <box
                    key={`${m.provider}/${m.model.id}`}
                    flexDirection="row"
                    backgroundColor={active ? theme.selection : undefined}
                    onMouseDown={() => {
                      setPane("models")
                      if (active) choose(m)
                      else setModelIdx(idx)
                    }}
                  >
                    <text width={2} fg={theme.accent}>
                      {active ? "→" : " "}
                    </text>
                    <text flexGrow={1} fg={active ? theme.fg : theme.muted}>
                      {active ? (
                        <strong>{truncate(m.model.id, rightWidth - 34 - tagWidth)}</strong>
                      ) : (
                        truncate(m.model.id, rightWidth - 34 - tagWidth)
                      )}
                      {badges(m.model, current)}
                    </text>
                    {searching ? <text fg={theme.subtle}>{truncate(m.providerName, tagWidth)}</text> : null}
                  </box>
                )
              })
            )}
          </box>
        </box>

        <box flexDirection="row" marginTop={1}>
          <text flexGrow={1}>
            <span fg={theme.subtle}>scope </span>
            <span fg={global ? theme.warning : theme.fg}>
              {global ? "global (saved to config)" : "this session"}
            </span>
            <span fg={theme.subtle}>{"  ctrl+g toggle"}</span>
          </text>
          <text fg={theme.subtle}>tab panes · ↑↓/scroll · enter/click switch · esc</text>
        </box>
      </box>
    </box>
  )
}

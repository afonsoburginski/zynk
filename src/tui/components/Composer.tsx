import { decodePasteBytes, type TextareaRenderable } from "@opentui/core"
import { useKeyboard, usePaste } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { filterPalette, type PaletteEntry } from "../../features/commands/registry"
import {
  HistoryCursor,
  collapsePaste,
  expandPastes,
  type PasteLimits,
  type PasteStore,
} from "../../features/composer/history"
import type { Completion } from "../../runtime/contracts/runtime"
import { glyphs } from "../../design-system/tokens"
import { truncate } from "../../design-system/components/primitives"
import { useTheme } from "../theme-context"

type Suggestion = { value: string; label: string; meta: string; tag?: string }

export interface ComposerProps {
  focused: boolean
  busy: boolean
  palette: PaletteEntry[]
  history: string[]
  completePath: (word: string) => Promise<Completion[]>
  onSubmit: (text: string) => void
  onHistoryPush: (text: string) => void
  placeholder: string
  width: number
  prefill?: { text: string; nonce: number }
  /** Text to add at the cursor (a file reference from the sidebar); a new nonce inserts it again. */
  insertion?: { text: string; nonce: number }
  /** Hermes paste-collapse limits from the user's config; undefined uses Hermes defaults. */
  pasteLimits?: PasteLimits
  /** Tallest the input may grow before it scrolls internally. */
  maxRows: number
}

const MAX_VISIBLE = 8
const NEWLINE_BINDINGS = [
  { name: "return", action: "submit" as const },
  { name: "kpenter", action: "submit" as const },
  { name: "return", shift: true, action: "newline" as const },
  { name: "return", meta: true, action: "newline" as const },
  { name: "j", ctrl: true, action: "newline" as const },
]

function endsLineWithBackslash(input: TextareaRenderable | null): boolean {
  if (!input) return false
  return input.plainText.slice(0, input.cursorOffset).endsWith("\\")
}

function currentMention(text: string): string | null {
  const match = text.match(/(?:^|\s)@([^\s]*)$/)
  return match ? match[1]! : null
}

export function Composer(props: ComposerProps) {
  const { theme } = useTheme()
  const ref = useRef<TextareaRenderable>(null)
  const [text, setText] = useState("")
  const [selected, setSelected] = useState(0)
  const [pathItems, setPathItems] = useState<Completion[]>([])
  const [dismissed, setDismissed] = useState(false)
  const history = useMemo(() => new HistoryCursor([...props.history]), [props.history])
  const pastes = useRef<PasteStore>({ placeholders: new Map() })

  const slashQuery =
    text.startsWith("/") && !text.includes("\n") && !/\s/.test(text.trim()) ? text.slice(1) : null
  const mention = currentMention(text)

  useEffect(() => {
    if (mention === null) {
      setPathItems([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      props
        .completePath(mention)
        .then((items) => live && setPathItems(items.slice(0, 50)))
        .catch(() => live && setPathItems([]))
    }, 80)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [mention])

  useEffect(() => {
    if (props.prefill && ref.current) {
      ref.current.setText(props.prefill.text)
      ref.current.gotoBufferEnd()
      setText(props.prefill.text)
    }
  }, [props.prefill?.nonce])

  useEffect(() => {
    const input = ref.current
    if (!props.insertion || !input) return
    const before = input.plainText.slice(0, input.cursorOffset)
    const lead = before && !/\s$/.test(before) ? " " : ""
    input.insertText(`${lead}${props.insertion.text} `)
    setText(input.plainText)
  }, [props.insertion?.nonce])

  const suggestions: Suggestion[] = useMemo(() => {
    if (dismissed) return []
    if (slashQuery !== null) {
      return filterPalette(props.palette, slashQuery, 30).map((e) => ({
        value: `/${e.name}`,
        label: `/${e.name}`,
        meta: e.description,
        tag: e.scope === "app" ? "zynk" : e.skill ? "skill" : e.category.toLowerCase(),
      }))
    }
    if (mention !== null) {
      return pathItems.map((i) => ({ value: i.text, label: i.display, meta: i.meta ?? "" }))
    }
    return []
  }, [slashQuery, mention, pathItems, props.palette, dismissed])

  useEffect(() => setSelected(0), [suggestions.length, slashQuery, mention])

  const setValue = (value: string) => {
    ref.current?.setText(value)
    ref.current?.gotoBufferEnd()
    setText(value)
  }

  const accept = (s: Suggestion) => {
    if (slashQuery !== null) {
      setValue(`${s.value} `)
    } else if (mention !== null) {
      const base = text.slice(0, text.length - mention.length - 1)
      const value = s.value.startsWith("@") ? s.value : `@${s.value}`
      setValue(`${base}${value}${value.endsWith("/") ? "" : " "}`)
    }
  }

  const submit = () => {
    const raw = ref.current?.plainText ?? text
    if (!raw.trim()) return
    // Decide from the submitted text, not from rendered state: fast typing can outrun a render.
    const isBareSlash = raw.startsWith("/") && !/\s/.test(raw.trim())
    if (isBareSlash && suggestions.length > 0 && slashQuery !== null) {
      const pick = suggestions[selected]
      // Enter on a partially typed command runs the highlighted match.
      if (pick && pick.value !== raw.trim()) {
        props.onSubmit(pick.value)
        props.onHistoryPush(pick.value)
        history.push(pick.value)
        setValue("")
        return
      }
    }
    const full = expandPastes(raw, pastes.current)
    pastes.current.placeholders.clear()
    history.push(raw)
    props.onHistoryPush(raw)
    props.onSubmit(full)
    setValue("")
    setDismissed(false)
  }

  // Clicking the transcript or any other focusable box steals focus from the textarea; while the
  // composer is meant to be focused, take it straight back so typing always lands in the input.
  const wantFocus = useRef(props.focused)
  wantFocus.current = props.focused
  useEffect(() => {
    const input = ref.current
    if (!input) return
    const reclaim = () => {
      setTimeout(() => {
        if (wantFocus.current && ref.current && !ref.current.focused) ref.current.focus()
      }, 0)
    }
    input.on("blurred", reclaim)
    return () => {
      input.off("blurred", reclaim)
    }
  }, [])
  useEffect(() => {
    if (props.focused && ref.current && !ref.current.focused) ref.current.focus()
  }, [props.focused])

  usePaste((event) => {
    if (!props.focused) return
    const pasted = decodePasteBytes(event.bytes)
    const token = collapsePaste(pasted, pastes.current, props.pasteLimits)
    if (token) {
      event.preventDefault()
      ref.current?.insertText(token)
      setText(ref.current?.plainText ?? "")
    }
  })

  const expandAll = () => {
    const raw = ref.current?.plainText ?? text
    const full = expandPastes(raw, pastes.current)
    pastes.current.placeholders.clear()
    setValue(full)
  }

  useKeyboard((key) => {
    if (!props.focused) return
    if (key.ctrl && key.name === "e" && pastes.current.placeholders.size > 0) {
      key.preventDefault()
      expandAll()
      return
    }
    const open = suggestions.length > 0
    if (key.name === "return" && !key.shift && !key.meta && endsLineWithBackslash(ref.current)) {
      // A trailing backslash continues the line, for terminals that send shift+enter as plain enter.
      key.preventDefault()
      ref.current?.deleteCharBackward()
      ref.current?.newLine()
      return
    }
    if (open && (key.name === "down" || (key.ctrl && key.name === "n"))) {
      key.preventDefault()
      setSelected((s) => (s + 1) % suggestions.length)
    } else if (open && (key.name === "up" || (key.ctrl && key.name === "p"))) {
      key.preventDefault()
      setSelected((s) => (s - 1 + suggestions.length) % suggestions.length)
    } else if (open && key.name === "tab") {
      key.preventDefault()
      const pick = suggestions[selected]
      if (pick) accept(pick)
    } else if (open && key.name === "escape") {
      key.preventDefault()
      setDismissed(true)
    } else if (open && mention !== null && key.name === "return" && !key.shift && !key.meta) {
      key.preventDefault()
      const pick = suggestions[selected]
      if (pick) accept(pick)
    } else if (!open && key.name === "up" && (ref.current?.cursorOffset ?? 0) === 0) {
      const prev = history.previous(ref.current?.plainText ?? "")
      if (prev !== undefined) {
        key.preventDefault()
        setValue(prev)
        if (ref.current) ref.current.cursorOffset = 0
      }
    } else if (
      !open &&
      key.name === "down" &&
      (ref.current?.cursorOffset ?? 0) >= (ref.current?.plainText.length ?? 0)
    ) {
      const next = history.next()
      if (next !== undefined) {
        key.preventDefault()
        setValue(next)
      }
    }
  })

  // Wrapped (visual) lines, not just newlines: a long pasted paragraph must stay fully visible.
  // Estimated from the inner width because the textarea's own count lags one layout pass.
  const innerWidth = Math.max(10, props.width - 8)
  const estimated = text
    .split("\n")
    .reduce((rows, line) => rows + Math.max(1, Math.ceil((line.length + 1) / innerWidth)), 0)
  const visualLines = Math.max(1, estimated, ref.current?.virtualLineCount ?? 0)
  const lines = Math.min(props.maxRows, visualLines)
  const pasted = [...pastes.current.placeholders.entries()].filter(([token]) => text.includes(token))
  const start = Math.max(0, Math.min(selected - MAX_VISIBLE + 1, suggestions.length - MAX_VISIBLE))
  const visible = suggestions.slice(start, start + MAX_VISIBLE)
  const labelWidth = Math.min(30, Math.max(10, ...visible.map((s) => s.label.length)) + 2)
  const tagWidth = Math.min(16, Math.max(0, ...visible.map((s) => (s.tag ?? "").length)) + 2)

  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
      <box
        flexDirection="row"
        border
        borderStyle="rounded"
        borderColor={props.focused ? theme.borderStrong : theme.border}
        paddingLeft={1}
        paddingRight={1}
      >
        <text width={2} flexShrink={0} fg={props.busy ? theme.subtle : theme.accent}>
          {"→ "}
        </text>
        <textarea
          ref={ref}
          focused={props.focused}
          flexGrow={1}
          height={lines}
          wrapMode="word"
          scrollMargin={1}
          placeholder={props.placeholder}
          placeholderColor={theme.subtle}
          textColor={theme.fg}
          focusedTextColor={theme.fg}
          backgroundColor={theme.bg}
          focusedBackgroundColor={theme.bg}
          keyBindings={NEWLINE_BINDINGS}
          onSubmit={submit}
          onContentChange={() => {
            setText(ref.current?.plainText ?? "")
            setDismissed(false)
          }}
        />
      </box>
      {visualLines > lines ? (
        <text
          paddingLeft={3}
          fg={theme.subtle}
        >{`${visualLines} lines · scroll inside the input with ↑↓`}</text>
      ) : null}
      {pasted.length > 0 ? (
        <box flexDirection="column" paddingLeft={3}>
          {pasted.map(([token, value]) => (
            <text key={token}>
              <span fg={theme.accentAlt}>{"▸ "}</span>
              <span fg={theme.muted}>{token}</span>
              <span
                fg={theme.subtle}
              >{`  ${truncate(value.split("\n").find((l) => l.trim()) ?? "", Math.max(10, props.width - token.length - 30))}`}</span>
            </text>
          ))}
          <text fg={theme.subtle}>
            {"ctrl+e expands pasted text into the input · sent in full either way"}
          </text>
        </box>
      ) : null}
      {visible.length > 0 ? (
        <box flexDirection="column" paddingLeft={3} paddingTop={0}>
          {visible.map((s, i) => {
            const active = start + i === selected
            return (
              <box key={s.value + i} flexDirection="row">
                <text width={2} fg={theme.accent}>
                  {active ? "→" : " "}
                </text>
                <text width={labelWidth} fg={active ? theme.fg : theme.muted}>
                  {active ? (
                    <strong>{truncate(s.label, labelWidth - 1)}</strong>
                  ) : (
                    truncate(s.label, labelWidth - 1)
                  )}
                </text>
                <text flexGrow={1} fg={active ? theme.muted : theme.subtle}>
                  {truncate(s.meta, Math.max(10, props.width - labelWidth - tagWidth - 10))}
                </text>
                {s.tag ? (
                  <text width={tagWidth} fg={theme.subtle}>
                    {s.tag}
                  </text>
                ) : null}
              </box>
            )
          })}
          {suggestions.length > MAX_VISIBLE ? (
            <text
              fg={theme.subtle}
            >{`  ${selected + 1}/${suggestions.length}  ↑↓ move · tab complete · enter run`}</text>
          ) : null}
        </box>
      ) : null}
    </box>
  )
}

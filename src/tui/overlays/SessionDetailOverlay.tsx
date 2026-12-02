import type { ScrollBoxRenderable } from "@opentui/core"
import { useKeyboard } from "@opentui/react"
import { homedir } from "node:os"
import { useEffect, useRef, useState } from "react"
import { tildePath } from "../../features/sidebar/history"
import type { SessionSummary, StoredMessage } from "../../runtime/contracts/runtime"
import { useTheme } from "../theme-context"

/** Messages read from the end of the conversation; enough to recall it, cheap to fetch. */
export const DETAIL_MESSAGES = 40
const LABEL_WIDTH = 12

function when(epochSeconds: number | undefined): string | undefined {
  if (!epochSeconds) return undefined
  const d = new Date(epochSeconds * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * A stored session's details (id, folder, branch, model, dates) over its last messages, read without
 * attaching. `r` resumes it, `y` copies the id, `i` puts the id in the composer.
 */
export function SessionDetailOverlay({
  session,
  width,
  height,
  readMessages,
  onResume,
  onCopyId,
  onInsertId,
  onClose,
}: {
  session: SessionSummary
  width: number
  height: number
  /** Undefined when the runtime cannot read a stored session. */
  readMessages: ((id: string) => Promise<StoredMessage[]>) | undefined
  onResume: () => void
  onCopyId: () => void
  onInsertId: () => void
  onClose: () => void
}) {
  const { theme } = useTheme()
  const scroll = useRef<ScrollBoxRenderable>(null)
  const [messages, setMessages] = useState<StoredMessage[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!readMessages) return
    let alive = true
    readMessages(session.id)
      .then((rows) => alive && setMessages(rows))
      .catch((e) => alive && setError(String(e instanceof Error ? e.message : e)))
    return () => {
      alive = false
    }
  }, [session.id, readMessages])

  useKeyboard((key) => {
    key.preventDefault()
    if (key.name === "escape" || key.sequence === "q") return onClose()
    if (key.sequence === "r") return onResume()
    if (key.sequence === "y") return onCopyId()
    if (key.sequence === "i") return onInsertId()
    const box = scroll.current
    if (!box) return
    if (key.name === "up" || key.sequence === "k") box.scrollBy(-1)
    else if (key.name === "down" || key.sequence === "j") box.scrollBy(1)
    else if (key.name === "pageup") box.scrollBy(-Math.max(1, height - 16))
    else if (key.name === "pagedown") box.scrollBy(Math.max(1, height - 16))
  })

  const panelWidth = Math.min(100, width - 4)
  const panelHeight = Math.max(12, height - 2)
  const fields: [string, string | undefined][] = [
    ["Id", session.id],
    ["Folder", session.cwd ? tildePath(session.cwd, homedir()) : undefined],
    ["Branch", session.gitBranch],
    ["Model", session.model],
    ["Source", session.source],
    ["Started", when(session.startedAt)],
    ["Last active", when(session.lastActiveAt)],
    ["Messages", session.messageCount === undefined ? undefined : String(session.messageCount)],
  ]
  const hints: [string, string][] = [
    ["r", "resume here"],
    ["y", "copy id"],
    ["i", "id to input"],
    ["↑↓ pgup pgdn", "scroll"],
    ["esc", "close"],
  ]

  return (
    <box
      position="absolute"
      top={1}
      left={Math.max(0, Math.floor((width - panelWidth) / 2))}
      width={panelWidth}
      height={panelHeight}
      flexDirection="column"
      backgroundColor={theme.elevated}
      border
      borderStyle="rounded"
      borderColor={theme.borderStrong}
      paddingLeft={2}
      paddingRight={2}
      zIndex={10}
    >
      <text fg={theme.fg} wrapMode="none">
        <strong>{session.title || "Untitled session"}</strong>
        <span fg={session.running ? theme.success : theme.subtle}>{session.running ? "  ● running" : ""}</span>
      </text>
      <box flexDirection="column" flexShrink={0} marginTop={1}>
        {fields
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <box key={label} flexDirection="row">
              <text width={LABEL_WIDTH} fg={theme.subtle} wrapMode="none">
                {label}
              </text>
              <text fg={label === "Id" ? theme.accent : theme.muted} wrapMode="char" selectable>
                {value}
              </text>
            </box>
          ))}
      </box>
      <text fg={theme.fg} marginTop={1}>
        Last messages
      </text>
      <scrollbox ref={scroll} flexGrow={1} stickyScroll stickyStart="bottom">
        {!readMessages ? (
          <text fg={theme.subtle}>Reading a stored session needs the Hermes gateway (hermes gateway).</text>
        ) : error ? (
          <text fg={theme.error}>{`Could not read the session: ${error}`}</text>
        ) : messages === null ? (
          <text fg={theme.subtle}>Reading messages…</text>
        ) : messages.length === 0 ? (
          <text fg={theme.subtle}>No messages stored.</text>
        ) : (
          messages.map((m, i) => (
            <box key={i} flexDirection="column" marginBottom={1}>
              <text fg={m.role === "user" ? theme.accent : theme.subtle} wrapMode="none">
                {m.role === "user" ? "You" : "Hermes"}
                {m.timestamp ? `  ${when(m.timestamp)}` : ""}
              </text>
              <text fg={m.role === "user" ? theme.fg : theme.muted} wrapMode="word">
                {m.text}
              </text>
            </box>
          ))
        )}
      </scrollbox>
      <text wrapMode="none" marginTop={1}>
        {hints.map(([keys, label], i) => (
          <span key={keys}>
            <span fg={theme.subtle}>{i ? " · " : ""}</span>
            <span fg={theme.muted}>{keys}</span>
            <span fg={theme.subtle}>{` ${label}`}</span>
          </span>
        ))}
      </text>
    </box>
  )
}

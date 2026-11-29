import type { ScrollBoxRenderable } from "@opentui/core"
import { forwardRef, memo } from "react"
import type { ConversationState, TranscriptItem } from "../../features/conversation/store"
import { glyphs } from "../../design-system/tokens"
import { useTheme } from "../theme-context"
import { ToolCall } from "./ToolCall"

const UserMessage = memo(function UserMessage({ text, queued }: { text: string; queued?: boolean }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="row" marginTop={1} backgroundColor={theme.surface} paddingLeft={1} paddingRight={1}>
      <text fg={theme.accent}>{glyphs.prompt} </text>
      <text fg={theme.fg} flexGrow={1}>
        {text}
      </text>
      {queued ? <text fg={theme.subtle}> queued</text> : null}
    </box>
  )
})

const AssistantMessage = memo(function AssistantMessage({
  text,
  streaming,
}: {
  text: string
  streaming: boolean
}) {
  const { theme, syntax } = useTheme()
  return (
    <box paddingLeft={2} marginTop={1}>
      <markdown content={text} syntaxStyle={syntax} streaming={streaming} fg={theme.fg} conceal />
    </box>
  )
})

function Notice({ level, text }: { level: string; text: string }) {
  const { theme } = useTheme()
  const color =
    level === "error"
      ? theme.error
      : level === "warn"
        ? theme.warning
        : level === "success"
          ? theme.success
          : theme.muted
  const glyph = level === "error" ? glyphs.failed : level === "success" ? glyphs.done : glyphs.bullet
  return (
    <box paddingLeft={2} marginTop={1}>
      <text fg={color}>
        {glyph} {text}
      </text>
    </box>
  )
}

function CommandOutput({ command, output }: { command: string; output: string }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="column" paddingLeft={2} marginTop={1}>
      <text fg={theme.subtle}>{command}</text>
      <text fg={theme.muted}>{output}</text>
    </box>
  )
}

function renderItem(
  item: TranscriptItem,
  props: { expanded: Set<string>; selectedTool?: string; width: number },
) {
  switch (item.kind) {
    case "user":
      return <UserMessage key={item.id} text={item.text} queued={item.queued} />
    case "assistant":
      return <AssistantMessage key={item.id} text={item.text} streaming={item.streaming} />
    case "tool":
      return (
        <ToolCall
          key={item.id}
          tool={item}
          expanded={props.expanded.has(item.id)}
          selected={props.selectedTool === item.id}
          width={props.width}
        />
      )
    case "notice":
      return <Notice key={item.id} level={item.level} text={item.text} />
    case "command":
      return <CommandOutput key={item.id} command={item.command} output={item.output} />
  }
}

export interface TranscriptProps {
  state: ConversationState
  expanded: Set<string>
  selectedTool?: string
  width: number
  intro: React.ReactNode
  empty: React.ReactNode
}

/**
 * Sticky-bottom scrollbox: follows new output while the user is at the bottom, and stops following
 * as soon as they scroll up, so reading history is never interrupted by streaming.
 */
export const Transcript = forwardRef<ScrollBoxRenderable, TranscriptProps>(function Transcript(
  { state, expanded, selectedTool, width, intro, empty },
  ref,
) {
  const { theme } = useTheme()
  return (
    <scrollbox
      ref={ref}
      flexGrow={1}
      stickyScroll
      stickyStart="bottom"
      paddingRight={1}
      style={{
        scrollbarOptions: {
          trackOptions: { foregroundColor: theme.borderStrong, backgroundColor: theme.bg },
        },
      }}
    >
      {intro}
      {state.items.length === 0
        ? empty
        : state.items.map((item) => renderItem(item, { expanded, selectedTool, width }))}
    </scrollbox>
  )
})

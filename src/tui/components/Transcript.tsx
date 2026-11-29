import type { ScrollBoxRenderable } from "@opentui/core"
import { forwardRef, memo } from "react"
import type { ConversationState, ToolItem, TranscriptItem } from "../../features/conversation/store"
import { formatDuration, formatTokens } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import { useTheme } from "../theme-context"
import { ToolGroup } from "./ToolCall"

const UserMessage = memo(function UserMessage({ text, queued }: { text: string; queued?: boolean }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="row" marginTop={1} backgroundColor={theme.surface} paddingRight={1}>
      <text fg={queued ? theme.subtle : theme.accent}>{"▌ "}</text>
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
    <box flexDirection="row" marginTop={1} paddingLeft={2}>
      <text fg={theme.accentAlt} width={2}>
        ●
      </text>
      <box flexGrow={1}>
        <markdown content={text} syntaxStyle={syntax} streaming={streaming} fg={theme.fg} conceal />
      </box>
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
    <box flexDirection="column" marginTop={1} paddingLeft={2}>
      <text fg={theme.subtle}>{command}</text>
      <box border={["left"]} borderColor={theme.border} paddingLeft={1}>
        <text fg={theme.muted}>{output}</text>
      </box>
    </box>
  )
}

/** /btw and /bg answers: kept visually apart from the main thread, which they do not change. */
function SideAnswer({ item }: { item: Extract<TranscriptItem, { kind: "side" }> }) {
  const { theme, syntax } = useTheme()
  return (
    <box
      flexDirection="column"
      marginTop={1}
      marginLeft={2}
      border={["left"]}
      borderColor={theme.accentAlt}
      paddingLeft={1}
    >
      <text>
        <span fg={theme.accentAlt}>{item.sideKind === "btw" ? "btw" : "background"}</span>
        {item.question ? <span fg={theme.muted}>{`  ${item.question}`}</span> : null}
      </text>
      <markdown
        content={item.text || "(no answer)"}
        syntaxStyle={syntax}
        streaming={false}
        fg={theme.fg}
        conceal
      />
    </box>
  )
}

function TurnFooter({ item }: { item: Extract<TranscriptItem, { kind: "turn" }> }) {
  const { theme } = useTheme()
  const parts: string[] = []
  if (item.durationS !== undefined) parts.push(formatDuration(item.durationS))
  if (item.toolNames.length)
    parts.push(`${item.toolNames.length} ${item.toolNames.length === 1 ? "action" : "actions"}`)
  if (item.outputTokens) parts.push(`${formatTokens(item.outputTokens)} tokens out`)
  if (item.contextPercent !== undefined) parts.push(`context ${item.contextPercent}%`)
  const color =
    item.status === "complete" ? theme.subtle : item.status === "error" ? theme.error : theme.warning
  const label = item.status === "complete" ? "done" : item.status
  return (
    <box paddingLeft={4} marginTop={1}>
      <text fg={theme.subtle}>
        <span fg={color}>{label}</span>
        {parts.length ? `  ${parts.join("  ·  ")}` : ""}
      </text>
    </box>
  )
}

type Block = { kind: "item"; item: TranscriptItem } | { kind: "tools"; id: string; tools: ToolItem[] }

/** Folds consecutive tool items into one block so a burst of actions reads as a unit. */
export function toBlocks(items: TranscriptItem[]): Block[] {
  const blocks: Block[] = []
  for (const item of items) {
    const last = blocks[blocks.length - 1]
    if (item.kind === "tool") {
      if (last?.kind === "tools") last.tools.push(item)
      else blocks.push({ kind: "tools", id: `g-${item.id}`, tools: [item] })
    } else {
      blocks.push({ kind: "item", item })
    }
  }
  return blocks
}

function renderBlock(block: Block, props: { expanded: Set<string>; selectedTool?: string; width: number }) {
  if (block.kind === "tools") {
    return (
      <ToolGroup
        key={block.id}
        tools={block.tools}
        expanded={props.expanded}
        selectedTool={props.selectedTool}
        width={props.width}
      />
    )
  }
  const item = block.item
  switch (item.kind) {
    case "user":
      return <UserMessage key={item.id} text={item.text} queued={item.queued} />
    case "assistant":
      return <AssistantMessage key={item.id} text={item.text} streaming={item.streaming} />
    case "notice":
      return <Notice key={item.id} level={item.level} text={item.text} />
    case "command":
      return <CommandOutput key={item.id} command={item.command} output={item.output} />
    case "turn":
      return <TurnFooter key={item.id} item={item} />
    case "side":
      return <SideAnswer key={item.id} item={item} />
    case "tool":
      return null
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
        : toBlocks(state.items).map((block) => renderBlock(block, { expanded, selectedTool, width }))}
    </scrollbox>
  )
})

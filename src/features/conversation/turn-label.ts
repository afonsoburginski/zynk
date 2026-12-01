import type { ConversationState } from "./store"
import { describeTool } from "./tool-labels"

/** What the running turn is doing right now, in a few words: the tool it runs, or its phase. */
export function turnLabel(state: ConversationState, pendingApproval: boolean): string {
  const turnItems = state.items.slice(state.turnStartIndex)
  const running = turnItems.findLast((i) => i.kind === "tool" && i.state === "running")
  const last = turnItems[turnItems.length - 1]
  const responding = last?.kind === "assistant" && last.streaming
  if (pendingApproval) return "Waiting for your approval"
  if (running && running.kind === "tool")
    return `${describeTool(running.name).running} ${running.label || running.preview || ""}`.trim()
  if (responding) return "Responding"
  if (state.thinking) return cleanStatus(state.thinking)
  return state.phase === "submitting" ? "Sending" : "Thinking"
}

/** Hermes thinking statuses carry a kaomoji and an ellipsis ("(◔_◔) reflecting..."); keep the word. */
export function cleanStatus(raw: string): string {
  const word = raw
    .replace(/^\(.*?\)\s*/, "")
    .replace(/[.…]+$/, "")
    .trim()
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "Thinking"
}

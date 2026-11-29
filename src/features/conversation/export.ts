import type { ConversationState } from "./store"

export function transcriptToMarkdown(state: ConversationState): string {
  const out: string[] = [`# ${state.title ?? "Zynk session"}`, ""]
  if (state.info.model)
    out.push(`Model: ${state.info.model}${state.info.provider ? ` (${state.info.provider})` : ""}`, "")
  for (const item of state.items) {
    switch (item.kind) {
      case "user":
        out.push("## User", "", item.text, "")
        break
      case "assistant":
        out.push("## Assistant", "", item.text, "")
        break
      case "tool":
        out.push(
          `- Tool \`${item.name}\`${item.preview ? `: ${item.preview}` : ""}${item.durationS ? ` (${item.durationS.toFixed(1)}s)` : ""}`,
        )
        if (item.inlineDiff) out.push("", "```diff", item.inlineDiff, "```", "")
        break
      case "notice":
        out.push(`> ${item.level}: ${item.text}`, "")
        break
      case "side":
        out.push(`> ${item.sideKind}${item.question ? `: ${item.question}` : ""}`, "", item.text, "")
        break
      case "command":
        out.push(`\`${item.command}\``, "", "```", item.output, "```", "")
        break
    }
  }
  return out.join("\n")
}

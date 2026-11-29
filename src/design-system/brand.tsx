import { useTheme } from "../tui/theme-context"

export const TAGLINE = "agents in sync"

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "")
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`
}

export function mix(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return rgbToHex([0, 1, 2].map((i) => ca[i]! + (cb[i]! - ca[i]!) * t) as [number, number, number])
}

/** Small inline mark for the persistent header: the name with the same resting gradient. */
export function InlineMark() {
  const { theme } = useTheme()
  const name = "zynk"
  return (
    <>
      {[...name].map((ch, i) => (
        <span key={i} fg={mix(theme.accent, theme.accentAlt, i / (name.length - 1))}>
          {ch}
        </span>
      ))}
    </>
  )
}

export const TIPS: string[] = [
  "@ pulls a file or folder into context. Try @src/",
  "Esc stops the agent mid-turn. Your next message can redirect it.",
  "Ctrl+R reopens any past Hermes session, including ones from the classic CLI.",
  "Ctrl+O expands every tool call; Ctrl+T lets you open them one by one.",
  "Type while the agent works. Follow-ups queue up behind the current turn.",
  'zynk -p "…" --output jsonl runs one turn headlessly for scripts and CI.',
  "/hermes:<name> reaches a Hermes command that shares a name with a Zynk one.",
  "Pastes longer than a dozen lines fold into a token; the full text is still sent.",
]

export function pickTip(seed = Date.now()): string {
  return TIPS[Math.floor(seed / 1000) % TIPS.length]!
}

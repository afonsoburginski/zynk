import { useEffect, useState } from "react"
import { useTheme } from "../tui/theme-context"

/** "zynk" in a two-row block face. Kept as data so it can be colored per column. */
export const WORDMARK = ["▀█ █▄█ █▄ █ █▄▀", "█▄  █  █ ▀█ █ █"] as const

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

/**
 * Color at position `x` (0..1) of a two-stop gradient that can travel: `phase` shifts it and the
 * cosine makes it loop seamlessly, so the motion reads as a wave rather than a sweep with a seam.
 */
export function waveColor(from: string, to: string, x: number, phase: number): string {
  const t = (1 - Math.cos((x + phase) * Math.PI * 2)) / 2
  return mix(from, to, t)
}

/**
 * The sync wave: while `active` (connecting, or a turn is starting) the gradient flows through the
 * wordmark; when idle it rests on a static blue→teal gradient.
 */
export function Wordmark({ active = false }: { active?: boolean }) {
  const { theme } = useTheme()
  const [phase, setPhase] = useState(0)
  useEffect(() => {
    if (!active) {
      setPhase(0)
      return
    }
    const id = setInterval(() => setPhase((p) => (p + 0.04) % 1), 60)
    return () => clearInterval(id)
  }, [active])
  const width = WORDMARK[0].length
  return (
    <box flexDirection="column" flexShrink={0}>
      {WORDMARK.map((row, r) => (
        <text key={r}>
          {[...row].map((ch, i) => {
            const x = i / (width - 1)
            const color = active
              ? waveColor(theme.accent, theme.accentAlt, x * 0.5, phase)
              : mix(theme.accent, theme.accentAlt, x)
            return (
              <span key={i} fg={color}>
                {ch}
              </span>
            )
          })}
        </text>
      ))}
    </box>
  )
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

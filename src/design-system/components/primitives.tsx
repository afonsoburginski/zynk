import { useEffect, useState } from "react"
import { glyphs, motion, spinnerFrames, stateColor, type ExecutionState } from "../tokens"
import { useTheme } from "../../tui/theme-context"

export function Spinner({ color }: { color?: string }) {
  const { theme } = useTheme()
  const [frame, setFrame] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setFrame((f) => (f + 1) % spinnerFrames.length), motion.spinnerMs)
    return () => clearInterval(id)
  }, [])
  return <span fg={color ?? theme.accent}>{spinnerFrames[frame]}</span>
}

/** Execution-state glyph. Running states animate; others are static so the screen stays calm. */
export function StateGlyph({ state }: { state: ExecutionState }) {
  const { theme } = useTheme()
  if (state === "running") return <Spinner color={stateColor(theme, state)} />
  return <span fg={stateColor(theme, state)}>{glyphs[state]}</span>
}

export function KeyHint({ keys, label }: { keys: string; label: string }) {
  const { theme } = useTheme()
  return (
    <text>
      <span fg={theme.fg}>{keys}</span>
      <span fg={theme.subtle}> {label}</span>
    </text>
  )
}

export function KeyHints({ hints }: { hints: [string, string][] }) {
  return (
    <box flexDirection="row" gap={3}>
      {hints.map(([keys, label]) => (
        <KeyHint key={keys} keys={keys} label={label} />
      ))}
    </box>
  )
}

export function Divider() {
  const { theme } = useTheme()
  return <box height={1} border={["top"]} borderColor={theme.border} />
}

export function Badge({
  label,
  tone = "muted",
}: {
  label: string
  tone?: "muted" | "accent" | "warning" | "error" | "success"
}) {
  const { theme } = useTheme()
  const color = {
    muted: theme.muted,
    accent: theme.accent,
    warning: theme.warning,
    error: theme.error,
    success: theme.success,
  }[tone]
  return <span fg={color}>{label}</span>
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return ""
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`
  const m = Math.floor(seconds / 60)
  return `${m}m ${Math.round(seconds % 60)}s`
}

export function formatTokens(n: number | undefined): string {
  if (n === undefined) return ""
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

export function truncate(text: string, max: number): string {
  const single = text.replace(/\s+/g, " ").trim()
  return single.length > max ? `${single.slice(0, Math.max(0, max - 1))}…` : single
}

const SHIMMER_MS = 70

/** One shared clock for all running indicators so they move in step and cost one timer. */
function useTick(active: boolean, ms = SHIMMER_MS): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setTick((t) => t + 1), ms)
    return () => clearInterval(id)
  }, [active, ms])
  return tick
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "")
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(ca[i]! + (cb[i]! - ca[i]!) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`
}

const START = performance.now()

/**
 * Sheen opacity at normalised position `x` (0..1) and wall-clock `secs`: a raised-cosine band sweeps
 * across in ~1.3 s, then rests off-screen until the 4 s cycle repeats. Resting between sweeps is what
 * keeps a long-running indicator calm instead of strobing.
 */
export function sheen(x: number, secs: number): number {
  const BAND = 0.38
  const CYCLE = 4
  const SWEEP = 0.32
  const p = (secs % CYCLE) / CYCLE
  const q = Math.min(1, p / SWEEP)
  const pos = -BAND + q * (1 + 2 * BAND)
  const d = Math.abs(x - pos)
  return d < BAND ? 0.5 * (1 + Math.cos((Math.PI * d) / BAND)) : 0
}

/**
 * Text with a soft highlight that sweeps across it and rests, while `active`. Ticks are only
 * render triggers; the phase comes from the wall clock, so speed is independent of frame rate.
 */
export function Shimmer({
  text,
  active = true,
  base,
  peak,
}: {
  text: string
  active?: boolean
  base?: string
  peak?: string
}) {
  const { theme } = useTheme()
  useTick(active, 83)
  const lo = base ?? theme.muted
  // The sweep peaks short of full foreground: a calm sheen, not a light running through the text.
  const hi = mixHex(lo, peak ?? theme.fg, 0.6)
  if (!active) return <span fg={lo}>{text}</span>
  const secs = (performance.now() - START) / 1000
  const n = Math.max(1, text.length - 1)
  const runs: { color: string; text: string }[] = []
  for (let i = 0; i < text.length; i++) {
    const level = Math.round(sheen(i / n, secs) * 4) / 4
    const color = level === 0 ? lo : mixHex(lo, hi, level)
    const last = runs[runs.length - 1]
    if (last && last.color === color) last.text += text[i]
    else runs.push({ color, text: text[i]! })
  }
  return (
    <>
      {runs.map((r, i) => (
        <span key={i} fg={r.color}>
          {r.text}
        </span>
      ))}
    </>
  )
}

/** A dot that breathes while active; solid otherwise. Reads as "live" without spinner noise. */
export function PulseDot({ active = true, color }: { active?: boolean; color?: string }) {
  const { theme } = useTheme()
  const tick = useTick(active, 110)
  const c = color ?? theme.success
  if (!active) return <span fg={c}>●</span>
  const phase = (Math.sin(tick / 3) + 1) / 2
  return <span fg={mixHex(theme.subtle, c, 0.35 + 0.65 * phase)}>●</span>
}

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

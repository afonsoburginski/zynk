import type { BoxRenderable, MouseEvent } from "@opentui/core"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "../tui/theme-context"
import { mix } from "./brand"

/** Density ramp from empty to solid; the brand letters sit in the dense end. */
export const RAMP = " .·:-=+*nykzZYNK#"

const TICK_MS = 66
const CELL_ASPECT = 2.1

type Point = { x: number; y: number }
interface Ripple extends Point {
  t0: number
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** Distance to the strokes of a "Z" laid over the unit square (x scaled by the field's aspect). */
function zDistance(p: Point, aspect: number): number {
  const top: [Point, Point] = [
    { x: 0.14 * aspect, y: 0.14 },
    { x: 0.86 * aspect, y: 0.14 },
  ]
  const diag: [Point, Point] = [
    { x: 0.86 * aspect, y: 0.14 },
    { x: 0.14 * aspect, y: 0.86 },
  ]
  const bottom: [Point, Point] = [
    { x: 0.14 * aspect, y: 0.86 },
    { x: 0.86 * aspect, y: 0.86 },
  ]
  return Math.min(segmentDistance(p, ...top), segmentDistance(p, ...diag), segmentDistance(p, ...bottom))
}

export interface FieldInput {
  cols: number
  rows: number
  t: number
  /** Second wave source; follows the pointer when it is over the field. */
  attractor?: Point
  ripples: Ripple[]
}

/**
 * Brightness 0..1 per cell: a "Z" mask modulated by two interfering circular waves (two agents
 * in sync) plus expanding pointer ripples. Pure, so it is unit-testable and cheap to profile.
 */
export function computeField({ cols, rows, t, attractor, ripples }: FieldInput): number[][] {
  const aspect = (cols - 1) / Math.max(1, rows - 1) / CELL_ASPECT
  const a: Point = { x: aspect * (0.3 + 0.12 * Math.cos(t * 0.35)), y: 0.35 + 0.18 * Math.sin(t * 0.5) }
  const b: Point = attractor
    ? { x: attractor.x * aspect, y: attractor.y }
    : { x: aspect * (0.7 + 0.12 * Math.sin(t * 0.3)), y: 0.65 + 0.18 * Math.cos(t * 0.45) }
  const out: number[][] = []
  for (let r = 0; r < rows; r++) {
    const row: number[] = []
    const y = rows === 1 ? 0.5 : r / (rows - 1)
    for (let c = 0; c < cols; c++) {
      const x = (cols === 1 ? 0.5 : c / (cols - 1)) * aspect
      const p = { x, y }
      const s1 = Math.sin(Math.hypot(x - a.x, y - a.y) * 18 - t * 2.2)
      const s2 = Math.sin(Math.hypot(x - b.x, y - b.y) * 18 - t * 2.2)
      const wave = (s1 + s2 + 2) / 4
      const mask = Math.max(0, 1 - zDistance(p, aspect) / 0.13)
      let v = 0.03 + 0.66 * mask + wave * (0.15 + 0.3 * mask)
      for (const rp of ripples) {
        const age = t - rp.t0
        const ring = Math.hypot(x - rp.x * aspect, y - rp.y) - age * 0.9
        v += 0.6 * Math.exp(-(ring * ring) / 0.004) * Math.max(0, 1 - age / 1.6)
      }
      row.push(Math.max(0, Math.min(1, v)))
    }
    out.push(row)
  }
  return out
}

const BUCKETS = 7

export interface SyncFieldProps {
  cols: number
  rows: number
  /** Runs the animation; when false the field holds a still frame. */
  animate: boolean
  /** Connecting or working: the waves travel faster. */
  energetic?: boolean
}

/** Interactive ASCII field: hover moves a wave source, click sends a ripple. */
export function SyncField({ cols, rows, animate, energetic = false }: SyncFieldProps) {
  const { theme } = useTheme()
  const ref = useRef<BoxRenderable>(null)
  const [t, setT] = useState(1.7)
  const [attractor, setAttractor] = useState<Point | undefined>()
  const [ripples, setRipples] = useState<Ripple[]>([])
  const speed = energetic ? 2.2 : 1

  useEffect(() => {
    if (!animate) return
    const id = setInterval(() => setT((v) => v + (TICK_MS / 1000) * speed), TICK_MS)
    return () => clearInterval(id)
  }, [animate, speed])

  const palette = useMemo(
    () =>
      Array.from({ length: BUCKETS }, (_, i) => {
        const k = i / (BUCKETS - 1)
        return k < 0.5
          ? mix(theme.subtle, theme.accent, k * 2)
          : mix(theme.accent, theme.accentAlt, (k - 0.5) * 2)
      }),
    [theme],
  )

  const local = (e: MouseEvent): Point | undefined => {
    const box = ref.current
    if (!box) return undefined
    const x = (e.x - box.x) / Math.max(1, cols - 1)
    const y = (e.y - box.y) / Math.max(1, rows - 1)
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : undefined
  }

  const field = computeField({ cols, rows, t, attractor, ripples })

  return (
    <box
      ref={ref}
      flexDirection="column"
      width={cols}
      height={rows}
      flexShrink={0}
      onMouseMove={(e) => setAttractor(local(e))}
      onMouseOut={() => setAttractor(undefined)}
      onMouseDown={(e) => {
        const p = local(e)
        // Faded ripples are dropped here; computeField already ignores them once they decay.
        if (p) setRipples((rs) => [...rs.filter((r) => t - r.t0 < 1.6).slice(-3), { ...p, t0: t }])
      }}
    >
      {field.map((row, r) => {
        // Group runs of the same color into one span: ~10x fewer nodes than one span per cell.
        const runs: { color: string; text: string }[] = []
        for (const v of row) {
          const ch = RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))]!
          const color = palette[Math.min(BUCKETS - 1, Math.floor(v * BUCKETS))]!
          const last = runs[runs.length - 1]
          if (last && last.color === color) last.text += ch
          else runs.push({ color, text: ch })
        }
        return (
          <text key={r}>
            {runs.map((run, i) => (
              <span key={i} fg={run.color}>
                {run.text}
              </span>
            ))}
          </text>
        )
      })}
    </box>
  )
}

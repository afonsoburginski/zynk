import type { BoxRenderable } from "@opentui/core"
import { useBlur, useFocus } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "../tui/theme-context"
import { mix } from "./brand"

/**
 * Luminance ramp, darkest to brightest. Letters sit in the mid-tones the way glyph-art ramps do;
 * the brand letters are spread through it so the mark reads as text up close.
 */
export const RAMP = " .·:-=+ynkzYNKZ0$#"

const TICK_MS = 80
/** Terminal cells are roughly twice as tall as wide. */
const CELL_ASPECT = 2.05
const MAX_STEPS = 56
const HIT_EPS = 0.0025
const FAR = 7

type V3 = [number, number, number]

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

function sdBox2(px: number, py: number, hx: number, hy: number): number {
  const dx = Math.abs(px) - hx
  const dy = Math.abs(py) - hy
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0)
}

function sdSegment2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax
  const pay = py - ay
  const bax = bx - ax
  const bay = by - ay
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)))
  return Math.hypot(pax - bax * h, pay - bay * h)
}

/** Signed distance to a "Z" in the XY plane. */
function sdZ2(x: number, y: number): number {
  const bars = Math.min(sdBox2(x, y - 0.6, 0.74, 0.15), sdBox2(x, y + 0.6, 0.74, 0.15))
  const diagonal = sdSegment2(x, y, 0.58, 0.48, -0.58, -0.48) - 0.15
  return Math.min(bars, diagonal)
}

/** The Z extruded along Z with rounded edges. */
function sdMark(p: V3): number {
  const wx = sdZ2(p[0], p[1])
  const wy = Math.abs(p[2]) - 0.2
  return Math.min(Math.max(wx, wy), 0) + Math.hypot(Math.max(wx, 0), Math.max(wy, 0)) - 0.035
}

function rotate(p: V3, yaw: number, pitch: number): V3 {
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const x1 = p[0] * cy + p[2] * sy
  const z1 = -p[0] * sy + p[2] * cy
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  return [x1, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp]
}

const TETRA: V3[] = [
  [1, -1, -1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, 1, 1],
]

/** Surface normal by tetrahedral differences: four SDF samples instead of six. */
function normalAt(p: V3, yaw: number, pitch: number): V3 {
  const e = 0.002
  const n: V3 = [0, 0, 0]
  for (const k of TETRA) {
    const d = sdMark(rotate([p[0] + k[0] * e, p[1] + k[1] * e, p[2] + k[2] * e], yaw, pitch))
    n[0] += k[0] * d
    n[1] += k[1] * d
    n[2] += k[2] * d
  }
  return norm(n)
}

const LIGHT = norm([-0.55, 0.7, -0.65])

function shade(origin: V3, dir: V3, yaw: number, pitch: number): number {
  let dist = 0
  for (let i = 0; i < MAX_STEPS; i++) {
    const p: V3 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist, origin[2] + dir[2] * dist]
    // Rotating the sample point by the inverse pose rotates the object.
    const d = sdMark(rotate(p, -yaw, -pitch))
    if (d < HIT_EPS) {
      const n = normalAt(p, -yaw, -pitch)
      const diffuse = Math.max(0, dot(n, LIGHT))
      const half = norm([LIGHT[0] - dir[0], LIGHT[1] - dir[1], LIGHT[2] - dir[2]])
      const specular = Math.pow(Math.max(0, dot(n, half)), 28)
      const rim = Math.pow(1 - Math.max(0, -dot(n, dir)), 3)
      return Math.min(1, 0.16 + 0.62 * diffuse + 0.45 * specular + 0.18 * rim)
    }
    dist += d
    if (dist > FAR) break
  }
  return 0
}

export interface MarkPose {
  yaw: number
  pitch: number
}

/**
 * Raymarches the extruded Z and returns luminance 0..1 per cell. Two vertical samples per cell
 * (cells are tall) smooth the edges. Pure: deterministic for a given size and pose.
 */
export function renderMark(cols: number, rows: number, pose: MarkPose): number[][] {
  const origin: V3 = [0, 0, -3.4]
  const aspect = cols / rows / CELL_ASPECT
  const scale = 0.6
  const out: number[][] = []
  for (let r = 0; r < rows; r++) {
    const row: number[] = []
    for (let c = 0; c < cols; c++) {
      let sum = 0
      for (const offset of [0.3, 0.7]) {
        const u = ((c + 0.5) / cols) * 2 - 1
        const v = 1 - ((r + offset) / rows) * 2
        sum += shade(origin, norm([u * aspect * scale * 0.5, v * scale * 0.5, 1]), pose.yaw, pose.pitch)
      }
      row.push(sum / 2)
    }
    out.push(row)
  }
  return out
}

const LEVELS = 8

export interface SyncFieldProps {
  cols: number
  rows: number
  /** Runs the animation; when false the mark holds its resting pose. */
  animate: boolean
  /** Connecting or working: the mark sways faster. */
  energetic?: boolean
}

/**
 * The Zynk mark: a shaded 3D "Z" drawn in glyphs, monochrome like the rest of the UI. It sways on
 * its own and spins when dragged.
 */
export function SyncField({ cols, rows, animate, energetic = false }: SyncFieldProps) {
  const { theme } = useTheme()
  const ref = useRef<BoxRenderable>(null)
  const [t, setT] = useState(0.9)
  const [focused, setFocused] = useState(true)
  const [spin, setSpin] = useState(0)
  const pose = useRef<MarkPose>({ yaw: 0.5, pitch: -0.18 })
  const dragFrom = useRef<number | null>(null)

  // Hidden terminals get no frames: pausing on blur saves CPU and avoids redraw bursts on return.
  useFocus(() => setFocused(true))
  useBlur(() => setFocused(false))
  const running = animate && focused

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setT((v) => v + (TICK_MS / 1000) * (energetic ? 2.4 : 1)), TICK_MS)
    return () => clearInterval(id)
  }, [running, energetic])

  // Target pose: a slow sway plus whatever spin the user dragged in; eased per tick.
  const target: MarkPose = { yaw: 0.55 * Math.sin(t * 0.7) + spin, pitch: -0.16 + 0.1 * Math.sin(t * 0.43) }
  const ease = animate ? 0.18 : 1
  pose.current = {
    yaw: pose.current.yaw + (target.yaw - pose.current.yaw) * ease,
    pitch: pose.current.pitch + (target.pitch - pose.current.pitch) * ease,
  }
  const { yaw, pitch } = pose.current
  const lum = useMemo(() => renderMark(cols, rows, { yaw, pitch }), [cols, rows, yaw, pitch])

  const grays = useMemo(
    () =>
      Array.from({ length: LEVELS }, (_, i) => mix(theme.subtle, theme.fg, Math.pow(i / (LEVELS - 1), 0.8))),
    [theme],
  )

  return (
    <box
      ref={ref}
      flexDirection="column"
      width={cols}
      height={rows}
      flexShrink={0}
      onMouseDown={(e) => (dragFrom.current = e.x)}
      onMouseDrag={(e) => {
        if (dragFrom.current === null) return
        const from = dragFrom.current
        setSpin((s) => s + (e.x - from) * 0.12)
        dragFrom.current = e.x
      }}
      onMouseUp={() => (dragFrom.current = null)}
    >
      {lum.map((row, r) => {
        // Runs of equal gray share a span, keeping a frame to a few dozen nodes.
        const runs: { color: string; text: string }[] = []
        for (const v of row) {
          const ch = RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))]!
          const color = grays[Math.min(LEVELS - 1, Math.floor(v * LEVELS))]!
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

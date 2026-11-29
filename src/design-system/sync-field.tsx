import type { BoxRenderable } from "@opentui/core"
import { useBlur, useFocus } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "../tui/theme-context"
import { mix } from "./brand"

/**
 * Luminance ramp, darkest to brightest: dots for the halo, then uppercase glyphs. Printed on a
 * spaced grid (glyph + space) so every sample is a square cell, the way glyph-art renders read.
 */
export const RAMP = " .:=+ZYNKSO0$#&"

const TICK_MS = 80
/** A glyph plus a space is about as wide as a cell is tall. */
const SAMPLE_ASPECT = 1.02
const MAX_STEPS = 90
const HIT_EPS = 0.003
const FAR = 7
/** The twist makes the field non-Euclidean; under-stepping keeps the march from overshooting. */
const STEP_SCALE = 0.6

type V3 = [number, number, number]

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

function sdRoundBox2(x: number, y: number, hx: number, hy: number, r: number): number {
  const dx = Math.abs(x) - hx + r
  const dy = Math.abs(y) - hy + r
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r
}

/**
 * A flat ribbon swept around a ring with one full twist per lap: two faces that keep trading
 * places, the "in sync" loop.
 */
function sdRibbon(p: V3): number {
  const angle = Math.atan2(p[2], p[0])
  const radial = Math.hypot(p[0], p[2]) - 0.78
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const qx = radial * c - p[1] * s
  const qy = radial * s + p[1] * c
  return sdRoundBox2(qx, qy, 0.34, 0.055, 0.03)
}

function rotate(p: V3, yaw: number, pitch: number): V3 {
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const y1 = p[1] * cp - p[2] * sp
  const z1 = p[1] * sp + p[2] * cp
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  return [p[0] * cy + z1 * sy, y1, -p[0] * sy + z1 * cy]
}

const TETRA: V3[] = [
  [1, -1, -1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, 1, 1],
]

function normalAt(p: V3, yaw: number, pitch: number): V3 {
  const e = 0.002
  const n: V3 = [0, 0, 0]
  for (const k of TETRA) {
    const d = sdRibbon(rotate([p[0] + k[0] * e, p[1] + k[1] * e, p[2] + k[2] * e], yaw, pitch))
    n[0] += k[0] * d
    n[1] += k[1] * d
    n[2] += k[2] * d
  }
  return norm(n)
}

const LIGHT = norm([-0.5, 0.75, -0.6])

/** Luminance for a ray: shaded surface on a hit, otherwise a faint halo from the closest approach. */
function shade(origin: V3, dir: V3, yaw: number, pitch: number): number {
  let dist = 0
  let closest = Infinity
  for (let i = 0; i < MAX_STEPS; i++) {
    const p: V3 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist, origin[2] + dir[2] * dist]
    const d = sdRibbon(rotate(p, yaw, pitch))
    closest = Math.min(closest, d)
    if (d < HIT_EPS) {
      const n = normalAt(p, yaw, pitch)
      // Ribbon faces are two-sided: light whichever side faces the camera.
      const facing = dot(n, dir) > 0 ? ([-n[0], -n[1], -n[2]] as V3) : n
      const diffuse = Math.max(0, dot(facing, LIGHT))
      const half = norm([LIGHT[0] - dir[0], LIGHT[1] - dir[1], LIGHT[2] - dir[2]])
      const specular = Math.pow(Math.max(0, dot(facing, half)), 24)
      return Math.min(1, 0.3 + 0.55 * diffuse + 0.4 * specular)
    }
    dist += d * STEP_SCALE
    if (dist > FAR) break
  }
  // Halo: stays inside the dot range of the ramp so the background never reads as surface.
  return Math.max(0, 0.18 - closest * 0.32)
}

export interface MarkPose {
  yaw: number
  pitch: number
}

/**
 * Raymarches the ribbon on a square-sample grid and returns luminance 0..1 per sample.
 * Pure: deterministic for a given size and pose.
 */
export function renderMark(samplesX: number, rows: number, pose: MarkPose): number[][] {
  const origin: V3 = [0, 0, -3.1]
  const aspect = (samplesX / rows) * SAMPLE_ASPECT
  const scale = 0.62
  const out: number[][] = []
  for (let r = 0; r < rows; r++) {
    const row: number[] = []
    for (let c = 0; c < samplesX; c++) {
      const u = ((c + 0.5) / samplesX) * 2 - 1
      const v = 1 - ((r + 0.5) / rows) * 2
      row.push(shade(origin, norm([u * aspect * scale * 0.5, v * scale * 0.5, 1]), pose.yaw, pose.pitch))
    }
    out.push(row)
  }
  return out
}

/** Glyph for a luminance value. */
export function glyphFor(v: number): string {
  return RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))]!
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
 * The Zynk mark: a twisted ribbon loop raymarched into spaced uppercase glyphs over a dotted halo,
 * in grays. It turns on its own and spins when dragged.
 */
export function SyncField({ cols, rows, animate, energetic = false }: SyncFieldProps) {
  const { theme } = useTheme()
  const ref = useRef<BoxRenderable>(null)
  const [t, setT] = useState(0.9)
  const [focused, setFocused] = useState(true)
  const [spin, setSpin] = useState(0)
  const pose = useRef<MarkPose>({ yaw: 0.4, pitch: 0.95 })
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
  const target: MarkPose = { yaw: t * 0.45 + spin, pitch: 0.95 + 0.18 * Math.sin(t * 0.37) }
  const ease = animate ? 0.18 : 1
  pose.current = {
    yaw: pose.current.yaw + (target.yaw - pose.current.yaw) * ease,
    pitch: pose.current.pitch + (target.pitch - pose.current.pitch) * ease,
  }
  const { yaw, pitch } = pose.current
  const samples = Math.ceil(cols / 2)
  const lum = useMemo(() => renderMark(samples, rows, { yaw, pitch }), [samples, rows, yaw, pitch])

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
          const ch = glyphFor(v)
          const color = grays[Math.min(LEVELS - 1, Math.floor(v * LEVELS))]!
          const last = runs[runs.length - 1]
          const cell = last ? ` ${ch}` : ch
          if (last && last.color === color) last.text += cell
          else runs.push({ color, text: cell })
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

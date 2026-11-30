import type { BoxRenderable } from "@opentui/core"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTheme } from "../tui/theme-context"
import { mix } from "./brand"

/**
 * Luminance ramp, darkest to brightest, 24 steps: dots and thin punctuation for the halo and
 * shadows, lowercase for mid-tones, the brand capitals and heavy glyphs for highlights. More
 * steps and finer glyphs read as a smoother surface at terminal resolution.
 */
export const RAMP = " .·,:;-~=+*ncvzyukxZYNK#%@"

const TICK_MS = 66
const START_T = 0.9
/** Connecting or working: the sway runs this many times faster. */
const ENERGETIC_SPEED = 2.4
/** A stall longer than this (suspend, debugger) advances the pose by this much, not by the whole gap. */
const MAX_FRAME_GAP_MS = 250
/** Terminal cells are about twice as tall as they are wide. */
const CELL_ASPECT = 2.05
const MAX_STEPS = 64
const HIT_EPS = 0.003
const FAR = 7
const STEP_SCALE = 1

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

/** Signed distance to a "Z" in the XY plane: two bars and a thick diagonal. */
function sdZ2(x: number, y: number): number {
  const bars = Math.min(sdBox2(x, y - 0.62, 0.72, 0.17), sdBox2(x, y + 0.62, 0.72, 0.17))
  const diagonal = sdSegment2(x, y, 0.55, 0.48, -0.55, -0.48) - 0.17
  return Math.min(bars, diagonal)
}

/** The Z extruded along depth with rounded edges. */
function sdShape(p: V3): number {
  const wx = sdZ2(p[0], p[1])
  const wy = Math.abs(p[2]) - 0.24
  return Math.min(Math.max(wx, wy), 0) + Math.hypot(Math.max(wx, 0), Math.max(wy, 0)) - 0.04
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
    const d = sdShape(rotate([p[0] + k[0] * e, p[1] + k[1] * e, p[2] + k[2] * e], yaw, pitch))
    n[0] += k[0] * d
    n[1] += k[1] * d
    n[2] += k[2] * d
  }
  return norm(n)
}

const LIGHT = norm([-0.5, 0.75, -0.6])

/** Luminance for a ray: shaded surface on a hit, otherwise a faint halo from the closest approach. */
/** The Z fits inside this sphere around the origin; rays that miss it skip the march. */
const BOUND_R = 1.7

function shade(origin: V3, dir: V3, yaw: number, pitch: number, sweep: number): number {
  // Closest approach of the ray to the sphere centre: a cheap, smooth halo for misses.
  const along = -dot(origin, dir)
  const miss = Math.hypot(origin[0] + dir[0] * along, origin[1] + dir[1] * along, origin[2] + dir[2] * along)
  // The halo has faded to zero before the bound, so skipping the march leaves no seam.
  if (miss > BOUND_R) return 0
  let dist = Math.max(0, along - BOUND_R)
  let closest = Infinity
  for (let i = 0; i < MAX_STEPS; i++) {
    const p: V3 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist, origin[2] + dir[2] * dist]
    const d = sdShape(rotate(p, yaw, pitch))
    closest = Math.min(closest, d)
    if (d < HIT_EPS) {
      const n = normalAt(p, yaw, pitch)
      const facing = n
      const diffuse = Math.max(0, dot(facing, LIGHT))
      const half = norm([LIGHT[0] - dir[0], LIGHT[1] - dir[1], LIGHT[2] - dir[2]])
      const specular = Math.pow(Math.max(0, dot(facing, half)), 24)
      // A soft diagonal band of light travels across the letter, giving faces a gradient.
      const band = 0.5 + 0.5 * Math.cos((p[0] - p[1]) * 2.4 - sweep)
      return Math.min(1, Math.max(0.24, 0.22 + 0.5 * diffuse + 0.3 * specular + 0.22 * band))
    }
    dist += d * STEP_SCALE
    if (dist > FAR) break
  }
  // Halo: stays inside the dot range of the ramp so the background never reads as surface.
  return Math.max(0, 0.2 - closest * 0.36)
}

export interface MarkPose {
  yaw: number
  pitch: number
  /** Phase of the travelling light band, in radians. */
  sweep?: number
}

/**
 * Raymarches the mark one sample per terminal cell and returns luminance 0..1 per cell.
 * Pure: deterministic for a given size and pose.
 */
export function renderMark(
  samplesX: number,
  rows: number,
  pose: MarkPose,
  /** Height/width of one sample: a glyph cell is ~2.05, a braille dot ~1.0. */
  sampleAspect = CELL_ASPECT,
): number[][] {
  const origin: V3 = [0, 0, -3.2]
  const aspect = samplesX / rows / sampleAspect
  const scale = 0.62
  const out: number[][] = []
  for (let r = 0; r < rows; r++) {
    const row: number[] = []
    for (let c = 0; c < samplesX; c++) {
      const u = ((c + 0.5) / samplesX) * 2 - 1
      const v = 1 - ((r + 0.5) / rows) * 2
      row.push(
        shade(
          origin,
          norm([u * aspect * scale * 0.5, v * scale * 0.5, 1]),
          pose.yaw,
          pose.pitch,
          pose.sweep ?? 0,
        ),
      )
    }
    out.push(row)
  }
  return out
}

/** Glyph for a luminance value. */
export function glyphFor(v: number): string {
  return RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))]!
}

/** 4×4 Bayer matrix, normalised to (0,1): ordered dithering turns luminance into dot density. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

/** Bit for each dot of a braille cell, indexed [row][col] (Unicode braille patterns, U+2800). */
const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

/**
 * Braille rendering: each terminal cell holds a 2×4 grid of dots, 8× the glyph resolution. Dots
 * are lit by ordered dithering against the luminance; the cell's mean luminance drives its gray.
 */
export function renderBraille(cols: number, rows: number, pose: MarkPose): { ch: string; v: number }[][] {
  const lum = renderMark(cols * 2, rows * 4, pose, CELL_ASPECT / 2)
  const out: { ch: string; v: number }[][] = []
  for (let r = 0; r < rows; r++) {
    const line: { ch: string; v: number }[] = []
    for (let c = 0; c < cols; c++) {
      let bits = 0
      let sum = 0
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const y = r * 4 + dy
          const x = c * 2 + dx
          const v = lum[y]![x]!
          sum += v
          // Halo values stay dark: braille dots there read as noise rather than glow.
          const surface = v >= 0.24 ? 0.25 + (v - 0.24) * 1.1 : 0
          if (surface > BAYER[(y % 4) * 4 + (x % 4)]!) bits |= BRAILLE_BITS[dy]![dx]!
        }
      }
      line.push({ ch: String.fromCharCode(0x2800 + bits), v: sum / 8 })
    }
    out.push(line)
  }
  return out
}

const LEVELS = 12

export interface SyncFieldProps {
  cols: number
  rows: number
  /** Runs the animation; when false the mark holds its resting pose. */
  animate: boolean
  /** Connecting or working: the mark sways faster. */
  energetic?: boolean
  /** `braille`: 2×4 dots per cell (8× resolution). `glyph`: one shaded character per cell. */
  style?: "braille" | "glyph"
}

/**
 * The Zynk mark: a 3D "Z" raymarched one glyph per cell over a dotted halo, in grays.
 * It sways on its own and spins when dragged.
 */
export function SyncField({ cols, rows, animate, energetic = false, style = "braille" }: SyncFieldProps) {
  const { theme } = useTheme()
  const ref = useRef<BoxRenderable>(null)
  const [t, setT] = useState(START_T)
  const [spin, setSpin] = useState(0)
  const pose = useRef<MarkPose>({ yaw: 0.35, pitch: -0.12 })
  const dragFrom = useRef<number | null>(null)

  // Never paused on terminal blur: editors such as VS Code report blur whenever another pane takes
  // focus, which froze the mark while it was still on screen. Time comes from the clock, not a tick
  // count, so a late timer shows the right pose on its next frame instead of resuming a frozen one.
  useEffect(() => {
    if (!animate) return
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      const dt = Math.min(now - last, MAX_FRAME_GAP_MS) / 1000
      last = now
      setT((v) => v + dt * (energetic ? ENERGETIC_SPEED : 1))
    }, TICK_MS)
    return () => clearInterval(id)
  }, [animate, energetic])

  // Target pose: a slow sway plus whatever spin the user dragged in; eased per tick.
  // Sway within ±0.6 rad so the letter never turns edge-on and always reads as a Z.
  const target: MarkPose = { yaw: 0.55 * Math.sin(t * 0.6) + spin, pitch: -0.12 + 0.1 * Math.sin(t * 0.41) }
  const ease = animate ? 0.18 : 1
  pose.current = {
    yaw: pose.current.yaw + (target.yaw - pose.current.yaw) * ease,
    pitch: pose.current.pitch + (target.pitch - pose.current.pitch) * ease,
  }
  const { yaw, pitch } = pose.current
  const sweep = t * 1.3
  const cells = useMemo(
    () =>
      style === "braille"
        ? renderBraille(cols, rows, { yaw, pitch, sweep })
        : renderMark(cols, rows, { yaw, pitch, sweep }).map((row) =>
            row.map((v) => ({ ch: glyphFor(v), v })),
          ),
    [style, cols, rows, yaw, pitch, sweep],
  )

  const grays = useMemo(
    () =>
      Array.from({ length: LEVELS }, (_, i) =>
        mix(theme.subtle, theme.fg, 0.85 * Math.pow(i / (LEVELS - 1), 0.9)),
      ),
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
      {cells.map((row, r) => {
        // Runs of equal gray share a span, keeping a frame to a few dozen nodes.
        const runs: { color: string; text: string }[] = []
        for (const { ch, v } of row) {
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

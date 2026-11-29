import { describe, expect, test } from "bun:test"
import { RAMP, renderMark } from "../../src/design-system/sync-field"

describe("renderMark", () => {
  const frame = renderMark(36, 13, { yaw: 0.4, pitch: -0.15 })
  const lit = (f: number[][]) => f.flat().filter((v) => v > 0).length

  test("returns a bounded grid of the requested size", () => {
    expect(frame).toHaveLength(13)
    expect(frame.every((r) => r.length === 36 && r.every((v) => v >= 0 && v <= 1))).toBe(true)
  })

  test("the mark fills the centre and leaves the corners empty", () => {
    expect(frame[0]![0]).toBe(0)
    expect(frame[12]![35]).toBe(0)
    expect(lit(frame)).toBeGreaterThan(80)
  })

  test("shading varies across the surface (lit faces vs grazing faces)", () => {
    const values = frame.flat().filter((v) => v > 0)
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3)
  })

  test("rotation changes the projection", () => {
    const turned = renderMark(36, 13, { yaw: 1.1, pitch: -0.15 })
    expect(lit(turned)).not.toBe(lit(frame))
  })

  test("ramp runs from blank to dense glyphs", () => {
    expect(RAMP[0]).toBe(" ")
    expect(RAMP.at(-1)).toBe("#")
  })
})

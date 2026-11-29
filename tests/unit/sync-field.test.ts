import { describe, expect, test } from "bun:test"
import { RAMP, renderMark } from "../../src/design-system/sync-field"

describe("renderMark", () => {
  const frame = renderMark(22, 12, { yaw: 0.4, pitch: 0.95 })
  const lit = (f: number[][]) => f.flat().filter((v) => v > 0).length

  test("returns a bounded grid of the requested size", () => {
    expect(frame).toHaveLength(12)
    expect(frame.every((r) => r.length === 22 && r.every((v) => v >= 0 && v <= 1))).toBe(true)
  })

  test("the mark fills the centre and leaves the corners empty", () => {
    expect(frame[0]![0]).toBe(0)
    expect(frame[11]![21]).toBe(0)
    expect(frame.flat().filter((v) => v > 0.3).length).toBeGreaterThan(40)
  })

  test("shading varies across the surface (lit faces vs grazing faces)", () => {
    const values = frame.flat().filter((v) => v > 0)
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3)
  })

  test("rotation changes the projection", () => {
    const turned = renderMark(22, 12, { yaw: 1.6, pitch: 0.95 })
    expect(lit(turned)).not.toBe(lit(frame))
  })

  test("ramp runs from blank to dense glyphs", () => {
    expect(RAMP[0]).toBe(" ")
    expect(RAMP.at(-1)).toBe("&")
  })
})

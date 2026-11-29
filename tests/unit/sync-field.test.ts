import { describe, expect, test } from "bun:test"
import { RAMP, computeField } from "../../src/design-system/sync-field"

describe("computeField", () => {
  const field = computeField({ cols: 30, rows: 9, t: 1.7, ripples: [] })
  const avg = (cells: number[]) => cells.reduce((a, b) => a + b, 0) / cells.length

  test("returns a bounded grid of the requested size", () => {
    expect(field).toHaveLength(9)
    expect(field.every((r) => r.length === 30 && r.every((v) => v >= 0 && v <= 1))).toBe(true)
  })

  test("the Z strokes are brighter than the empty corners", () => {
    const topBar = field[1]!.slice(6, 24)
    const emptyCorner = [field[3]![2]!, field[4]![1]!, field[5]![28]!, field[4]![27]!]
    expect(avg(topBar)).toBeGreaterThan(avg(emptyCorner) + 0.3)
  })

  test("a ripple brightens cells on its ring", () => {
    const base = computeField({ cols: 30, rows: 9, t: 2, ripples: [] })
    const rippled = computeField({ cols: 30, rows: 9, t: 2, ripples: [{ x: 0.5, y: 0.5, t0: 1.9 }] })
    const sum = (f: number[][]) => f.flat().reduce((a, b) => a + b, 0)
    expect(sum(rippled)).toBeGreaterThan(sum(base))
  })

  test("ramp runs from blank to the brand letters", () => {
    expect(RAMP[0]).toBe(" ")
    expect(RAMP).toContain("ZYNK")
  })
})

import { describe, expect, it } from 'vitest'
import { computeCameraFit, framingDirection } from '../src/lib/camera'

describe('computeCameraFit', () => {
  it('keeps fitDistance between min and max with zoom headroom', () => {
    const fit = computeCameraFit(1.12, 45)
    expect(fit.fitDistance).toBeGreaterThan(fit.minDistance)
    expect(fit.fitDistance).toBeLessThan(fit.maxDistance)
    expect(fit.maxDistance / fit.fitDistance).toBeGreaterThanOrEqual(40)
    expect(fit.fitDistance / fit.minDistance).toBeGreaterThanOrEqual(50)
    expect(fit.near).toBeLessThan(fit.fitDistance)
    expect(fit.far).toBeGreaterThan(fit.maxDistance)
  })

  it('handles tiny radii without NaN', () => {
    const fit = computeCameraFit(1e-6, 45)
    expect(Number.isFinite(fit.fitDistance)).toBe(true)
    expect(Number.isFinite(fit.minDistance)).toBe(true)
    expect(Number.isFinite(fit.maxDistance)).toBe(true)
    expect(fit.minDistance).toBeGreaterThan(0)
    expect(fit.maxDistance).toBeGreaterThan(fit.fitDistance)
  })

  it('handles huge radii (pre-normalization style)', () => {
    const fit = computeCameraFit(50000, 45)
    expect(fit.fitDistance).toBeGreaterThan(100000)
    expect(fit.maxDistance).toBeGreaterThan(fit.fitDistance * 30)
    expect(Number.isFinite(fit.near)).toBe(true)
    expect(Number.isFinite(fit.far)).toBe(true)
  })

  it('provides a unit framing direction', () => {
    const [x, y, z] = framingDirection()
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6)
  })
})

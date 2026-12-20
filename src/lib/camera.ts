/** Pure camera-fit helpers (unit-testable without WebGL). */

export interface CameraFitParams {
  fitDistance: number
  minDistance: number
  maxDistance: number
  near: number
  far: number
}

/**
 * Compute OrbitControls / perspective camera framing for a display-space
 * bounding-sphere radius. Used by the viewport and by regression tests.
 */
export function computeCameraFit(
  radius: number,
  fovDeg = 45,
): CameraFitParams {
  const safeRadius = Math.max(radius, 1e-4)
  const halfFovRad = (fovDeg * 0.5 * Math.PI) / 180
  const fitDistance = (safeRadius * 2.35) / Math.tan(halfFovRad)
  const minDistance = Math.max(safeRadius * 0.02, fitDistance * 0.01)
  const maxDistance = Math.max(fitDistance * 40, safeRadius * 80)
  const near = Math.max(fitDistance / 1000, safeRadius * 0.0005, 1e-4)
  const far = Math.max(maxDistance * 4, fitDistance * 100, safeRadius * 200)
  return { fitDistance, minDistance, maxDistance, near, far }
}

/** Default framing direction used by the viewport (normalized). */
export function framingDirection(): [number, number, number] {
  const x = 1
  const y = 0.72
  const z = 1
  const len = Math.hypot(x, y, z)
  return [x / len, y / len, z / len]
}

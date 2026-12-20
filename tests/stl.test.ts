import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  buildAsciiStlTriangle,
  computeBounds,
  geometryToBinaryStl,
  normalizeForDisplay,
  parseStlBuffer,
} from '../src/lib/stl'

function encoder(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer
}

function unitTriangleAscii(scale = 1, offset: [number, number, number] = [0, 0, 0]) {
  const [ox, oy, oz] = offset
  return buildAsciiStlTriangle(
    [
      [ox, oy, oz],
      [ox + scale, oy, oz],
      [ox, oy + scale, oz],
    ],
    [0, 0, 1],
    'tri',
  )
}

describe('parseStlBuffer', () => {
  it('parses ASCII STL and preserves real-world bounds before normalize', () => {
    const ascii = unitTriangleAscii(10)
    const parsed = parseStlBuffer(encoder(ascii), 'big-tri')
    expect(parsed.format).toBe('ASCII')
    expect(parsed.metadata.triangleCount).toBe(1)
    expect(parsed.metadata.bounds.x).toBeCloseTo(10, 5)
    expect(parsed.metadata.bounds.y).toBeCloseTo(10, 5)
    // Display geometry is normalized to max extent ~2
    parsed.geometry.computeBoundingBox()
    const size = new THREE.Vector3()
    parsed.geometry.boundingBox!.getSize(size)
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2, 5)
    parsed.geometry.dispose()
  })

  it('parses Binary STL round-trip', () => {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 5, 0, 0, 0, 5, 0], 3),
    )
    geom.computeVertexNormals()
    const bin = geometryToBinaryStl(geom)
    geom.dispose()

    const parsed = parseStlBuffer(bin, 'bin-tri')
    expect(parsed.format).toBe('Binary')
    expect(parsed.metadata.triangleCount).toBe(1)
    expect(parsed.metadata.bounds.x).toBeCloseTo(5, 5)
    parsed.geometry.dispose()
  })

  it('handles huge coordinates (100000+ units)', () => {
    const ascii = unitTriangleAscii(150000)
    const parsed = parseStlBuffer(encoder(ascii), 'huge')
    expect(parsed.metadata.bounds.x).toBeCloseTo(150000, 0)
    parsed.geometry.computeBoundingSphere()
    expect(parsed.geometry.boundingSphere!.radius).toBeLessThan(3)
    expect(parsed.geometry.boundingSphere!.radius).toBeGreaterThan(0.5)
    parsed.geometry.dispose()
  })

  it('handles micron-scale tiny models (0.001 units)', () => {
    const ascii = unitTriangleAscii(0.001)
    const parsed = parseStlBuffer(encoder(ascii), 'tiny')
    expect(parsed.metadata.bounds.x).toBeCloseTo(0.001, 6)
    parsed.geometry.computeBoundingBox()
    const size = new THREE.Vector3()
    parsed.geometry.boundingBox!.getSize(size)
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2, 5)
    parsed.geometry.dispose()
  })

  it('centers far-off-origin models (+10000 offset)', () => {
    const ascii = unitTriangleAscii(2, [10000, -8000, 12000])
    const parsed = parseStlBuffer(encoder(ascii), 'offset')
    expect(parsed.metadata.bounds.x).toBeCloseTo(2, 5)
    parsed.geometry.computeBoundingBox()
    const box = parsed.geometry.boundingBox!
    const cx = (box.min.x + box.max.x) / 2
    const cy = (box.min.y + box.max.y) / 2
    const cz = (box.min.z + box.max.z) / 2
    expect(Math.abs(cx)).toBeLessThan(1e-4)
    expect(Math.abs(cy)).toBeLessThan(1e-4)
    expect(Math.abs(cz)).toBeLessThan(1e-4)
    parsed.geometry.dispose()
  })

  it('handles elongated / thin aspect ratios', () => {
    const ascii = buildAsciiStlTriangle(
      [
        [0, 0, 0],
        [100, 0, 0],
        [0, 0.5, 0],
      ],
      [0, 0, 1],
      'elongated',
    )
    const parsed = parseStlBuffer(encoder(ascii), 'elongated')
    expect(parsed.metadata.bounds.x).toBeCloseTo(100, 5)
    expect(parsed.metadata.bounds.y).toBeCloseTo(0.5, 5)
    parsed.geometry.computeBoundingBox()
    const size = new THREE.Vector3()
    parsed.geometry.boundingBox!.getSize(size)
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2, 5)
    parsed.geometry.dispose()
  })

  it('recomputes degenerate / zero normals', () => {
    const ascii = buildAsciiStlTriangle(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [0, 0, 0],
      'denorm',
    )
    const parsed = parseStlBuffer(encoder(ascii), 'denorm')
    const n = parsed.geometry.getAttribute('normal')
    expect(n).toBeTruthy()
    const nx = n.getX(0)
    const ny = n.getY(0)
    const nz = n.getZ(0)
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5)
    parsed.geometry.dispose()
  })

  it('accepts irregular ASCII whitespace and solid name', () => {
    const ascii = [
      'solid   weird-name\twith spaces',
      'facet\tnormal\t0\t0\t1',
      'outer loop',
      'vertex  0   0  0',
      'vertex 1.0 0 0',
      'vertex 0 1.5e0 0',
      'endloop',
      'endfacet',
      'endsolid   weird-name\twith spaces',
      '',
    ].join('\n')
    const parsed = parseStlBuffer(encoder(ascii), 'ws')
    expect(parsed.format).toBe('ASCII')
    expect(parsed.metadata.triangleCount).toBe(1)
    parsed.geometry.dispose()
  })

  it('throws a clean error for empty files', () => {
    expect(() => parseStlBuffer(new ArrayBuffer(0), 'empty')).toThrow(/Empty STL/i)
  })

  it('throws a clean error for tiny/corrupted buffers', () => {
    expect(() => parseStlBuffer(encoder('not an stl'), 'bad')).toThrow()
  })

  it('throws for ASCII with no triangles', () => {
    const ascii = 'solid empty\nendsolid empty\n'
    expect(() => parseStlBuffer(encoder(ascii), 'empty-ascii')).toThrow(/No triangles/i)
  })

  it('treats solid-header binary files as Binary when size matches', () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const nonIndexed = geom.toNonIndexed()
    const bin = geometryToBinaryStl(nonIndexed)
    // Overwrite header with "solid..."
    const bytes = new Uint8Array(bin)
    const solid = new TextEncoder().encode('solid fake')
    bytes.set(solid, 0)
    const parsed = parseStlBuffer(bin, 'solid-bin')
    expect(parsed.format).toBe('Binary')
    expect(parsed.metadata.triangleCount).toBeGreaterThan(0)
    geom.dispose()
    nonIndexed.dispose()
    parsed.geometry.dispose()
  })
})

describe('normalizeForDisplay', () => {
  it('is a no-op for near-zero extents', () => {
    const g = new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3),
    )
    const scale = normalizeForDisplay(g)
    expect(scale).toBe(1)
    g.dispose()
  })

  it('reports bounds via computeBounds', () => {
    const g = new THREE.BoxGeometry(3, 4, 5)
    const b = computeBounds(g)
    expect(b.x).toBeCloseTo(3, 5)
    expect(b.y).toBeCloseTo(4, 5)
    expect(b.z).toBeCloseTo(5, 5)
    g.dispose()
  })
})

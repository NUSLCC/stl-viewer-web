import * as THREE from 'three'
import type { ModelBounds, ModelMetadata, StlFormat } from '../types'

export interface ParsedStl {
  geometry: THREE.BufferGeometry
  metadata: ModelMetadata
  format: StlFormat
}

function isAsciiStl(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 15) return false
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 256))
  let text = ''
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i]
    if (c === 0) return false
    text += String.fromCharCode(c)
  }
  if (!/^\s*solid[\s\n\r]/i.test(text)) return false

  // Binary STL can still start with "solid" in the header — prefer binary
  // when the triangle count matches the file length exactly.
  if (buffer.byteLength >= 84) {
    const view = new DataView(buffer)
    const triCount = view.getUint32(80, true)
    const expected = 84 + triCount * 50
    if (triCount > 0 && expected === buffer.byteLength) return false
  }
  return true
}

function pushComputedNormal(
  normals: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): void {
  const ux = bx - ax
  const uy = by - ay
  const uz = bz - az
  const vx = cx - ax
  const vy = cy - ay
  const vz = cz - az
  let nx = uy * vz - uz * vy
  let ny = uz * vx - ux * vz
  let nz = ux * vy - uy * vx
  const len = Math.hypot(nx, ny, nz)
  if (len < 1e-20 || !Number.isFinite(len)) {
    nx = 0
    ny = 0
    nz = 1
  } else {
    nx /= len
    ny /= len
    nz /= len
  }
  for (let k = 0; k < 3; k++) normals.push(nx, ny, nz)
}

function parseAsciiStl(text: string): THREE.BufferGeometry {
  const vertices: number[] = []
  const normals: number[] = []

  // Allow irregular whitespace and scientific notation in numbers
  const facetRe =
    /facet\s+normal\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)([\s\S]*?)endfacet/gi
  const vertexRe = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi

  let facetMatch: RegExpExecArray | null
  while ((facetMatch = facetRe.exec(text)) !== null) {
    let nx = parseFloat(facetMatch[1])
    let ny = parseFloat(facetMatch[2])
    let nz = parseFloat(facetMatch[3])
    const body = facetMatch[4]

    const verts: number[] = []
    let vMatch: RegExpExecArray | null
    vertexRe.lastIndex = 0
    while ((vMatch = vertexRe.exec(body)) !== null) {
      const x = parseFloat(vMatch[1])
      const y = parseFloat(vMatch[2])
      const z = parseFloat(vMatch[3])
      if (![x, y, z].every(Number.isFinite)) continue
      verts.push(x, y, z)
    }

    if (verts.length < 9) continue

    const cornerCount = Math.floor(verts.length / 3)
    for (let t = 1; t < cornerCount - 1; t++) {
      const i0 = 0
      const i1 = t * 3
      const i2 = (t + 1) * 3
      vertices.push(
        verts[i0],
        verts[i0 + 1],
        verts[i0 + 2],
        verts[i1],
        verts[i1 + 1],
        verts[i1 + 2],
        verts[i2],
        verts[i2 + 1],
        verts[i2 + 2],
      )

      const nLen =
        Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)
          ? Math.hypot(nx, ny, nz)
          : 0
      if (nLen > 1e-8) {
        const nnx = nx / nLen
        const nny = ny / nLen
        const nnz = nz / nLen
        for (let k = 0; k < 3; k++) normals.push(nnx, nny, nnz)
      } else {
        pushComputedNormal(
          normals,
          verts[i0],
          verts[i0 + 1],
          verts[i0 + 2],
          verts[i1],
          verts[i1 + 1],
          verts[i1 + 2],
          verts[i2],
          verts[i2 + 1],
          verts[i2 + 2],
        )
      }
    }
  }

  if (vertices.length === 0) {
    const looseVerts: number[] = []
    const vOnly = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi
    let m: RegExpExecArray | null
    while ((m = vOnly.exec(text)) !== null) {
      const x = parseFloat(m[1])
      const y = parseFloat(m[2])
      const z = parseFloat(m[3])
      if (![x, y, z].every(Number.isFinite)) continue
      looseVerts.push(x, y, z)
    }
    for (let i = 0; i + 8 < looseVerts.length; i += 9) {
      vertices.push(...looseVerts.slice(i, i + 9))
      pushComputedNormal(
        normals,
        looseVerts[i],
        looseVerts[i + 1],
        looseVerts[i + 2],
        looseVerts[i + 3],
        looseVerts[i + 4],
        looseVerts[i + 5],
        looseVerts[i + 6],
        looseVerts[i + 7],
        looseVerts[i + 8],
      )
    }
  }

  if (vertices.length === 0) {
    throw new Error('No triangles found in ASCII STL')
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geometry
}

function parseBinaryStl(buffer: ArrayBuffer): THREE.BufferGeometry {
  if (buffer.byteLength < 84) {
    throw new Error('Binary STL too small')
  }
  const view = new DataView(buffer)
  const triCount = view.getUint32(80, true)
  if (triCount === 0) {
    throw new Error('Binary STL has zero triangles')
  }
  const expected = 84 + triCount * 50
  if (expected > buffer.byteLength) {
    throw new Error('Binary STL truncated')
  }

  const vertices = new Float32Array(triCount * 9)
  const normals = new Float32Array(triCount * 9)

  let offset = 84
  let vIdx = 0
  let nIdx = 0
  let validTris = 0

  for (let i = 0; i < triCount; i++) {
    let nx = view.getFloat32(offset, true)
    let ny = view.getFloat32(offset + 4, true)
    let nz = view.getFloat32(offset + 8, true)
    offset += 12

    const v0x = view.getFloat32(offset, true)
    const v0y = view.getFloat32(offset + 4, true)
    const v0z = view.getFloat32(offset + 8, true)
    const v1x = view.getFloat32(offset + 12, true)
    const v1y = view.getFloat32(offset + 16, true)
    const v1z = view.getFloat32(offset + 20, true)
    const v2x = view.getFloat32(offset + 24, true)
    const v2y = view.getFloat32(offset + 28, true)
    const v2z = view.getFloat32(offset + 32, true)
    offset += 36
    offset += 2

    const coords = [v0x, v0y, v0z, v1x, v1y, v1z, v2x, v2y, v2z]
    if (!coords.every(Number.isFinite)) continue

    vertices[vIdx++] = v0x
    vertices[vIdx++] = v0y
    vertices[vIdx++] = v0z
    vertices[vIdx++] = v1x
    vertices[vIdx++] = v1y
    vertices[vIdx++] = v1z
    vertices[vIdx++] = v2x
    vertices[vIdx++] = v2y
    vertices[vIdx++] = v2z

    const nLen =
      Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)
        ? Math.hypot(nx, ny, nz)
        : 0
    if (nLen < 1e-8) {
      const ax = v1x - v0x
      const ay = v1y - v0y
      const az = v1z - v0z
      const bx = v2x - v0x
      const by = v2y - v0y
      const bz = v2z - v0z
      nx = ay * bz - az * by
      ny = az * bx - ax * bz
      nz = ax * by - ay * bx
      const len = Math.hypot(nx, ny, nz)
      if (len < 1e-20 || !Number.isFinite(len)) {
        nx = 0
        ny = 0
        nz = 1
      } else {
        nx /= len
        ny /= len
        nz /= len
      }
    } else {
      nx /= nLen
      ny /= nLen
      nz /= nLen
    }

    for (let k = 0; k < 3; k++) {
      normals[nIdx++] = nx
      normals[nIdx++] = ny
      normals[nIdx++] = nz
    }
    validTris++
  }

  if (validTris === 0) {
    throw new Error('Binary STL has no valid triangles')
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(vertices.subarray(0, validTris * 9), 3),
  )
  geometry.setAttribute(
    'normal',
    new THREE.BufferAttribute(normals.subarray(0, validTris * 9), 3),
  )
  return geometry
}

export function computeBounds(geometry: THREE.BufferGeometry): ModelBounds {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  if (!box || !Number.isFinite(box.min.x) || !Number.isFinite(box.max.x)) {
    return { x: 0, y: 0, z: 0 }
  }
  return {
    x: box.max.x - box.min.x,
    y: box.max.y - box.min.y,
    z: box.max.z - box.min.z,
  }
}

export function centerGeometry(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  if (!box) return
  const center = new THREE.Vector3()
  box.getCenter(center)
  if (![center.x, center.y, center.z].every(Number.isFinite)) return
  geometry.translate(-center.x, -center.y, -center.z)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
}

/**
 * Uniformly scale a centered geometry so its largest AABB extent equals
 * `targetMaxExtent`. Keeps tiny/huge STLs at a comfortable display size.
 */
export function normalizeForDisplay(
  geometry: THREE.BufferGeometry,
  targetMaxExtent = 2,
): number {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox
  if (!box) return 1
  const size = new THREE.Vector3()
  box.getSize(size)
  const maxExtent = Math.max(size.x, size.y, size.z)
  if (!Number.isFinite(maxExtent) || maxExtent < 1e-30) {
    // Degenerate / zero-volume: leave as-is (or tiny epsilon scale)
    return 1
  }
  const scale = targetMaxExtent / maxExtent
  if (!Number.isFinite(scale) || scale <= 0) return 1
  geometry.scale(scale, scale, scale)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return scale
}

export function geometryStats(geometry: THREE.BufferGeometry): {
  triangleCount: number
  vertexCount: number
} {
  const pos = geometry.getAttribute('position')
  if (!pos) return { triangleCount: 0, vertexCount: 0 }
  const index = geometry.getIndex()
  const triangleCount = index ? index.count / 3 : pos.count / 3
  return {
    triangleCount: Math.round(triangleCount),
    vertexCount: pos.count,
  }
}

export function parseStlBuffer(
  buffer: ArrayBuffer,
  name: string,
): ParsedStl {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('Empty STL file')
  }
  if (buffer.byteLength < 15) {
    throw new Error('STL file is too small or corrupted')
  }

  const format: StlFormat = isAsciiStl(buffer) ? 'ASCII' : 'Binary'
  let geometry: THREE.BufferGeometry

  try {
    if (format === 'ASCII') {
      const decoder = new TextDecoder('utf-8', { fatal: false })
      const text = decoder.decode(buffer)
      geometry = parseAsciiStl(text)
    } else {
      geometry = parseBinaryStl(buffer)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse STL'
    throw new Error(message)
  }

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals()
  }

  centerGeometry(geometry)
  const { triangleCount, vertexCount } = geometryStats(geometry)
  if (triangleCount === 0) {
    geometry.dispose()
    throw new Error('STL contains no triangles')
  }

  // Capture real-world bounds before display normalization
  const bounds = computeBounds(geometry)
  normalizeForDisplay(geometry)

  const metadata: ModelMetadata = {
    name,
    triangleCount,
    vertexCount,
    bounds,
    format,
    fileSize: buffer.byteLength,
  }

  return { geometry, metadata, format }
}

/** Convert a Three.js geometry into a binary STL ArrayBuffer. */
export function geometryToBinaryStl(geometry: THREE.BufferGeometry): ArrayBuffer {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry
  const pos = nonIndexed.getAttribute('position') as THREE.BufferAttribute
  const triCount = Math.floor(pos.count / 3)

  const buffer = new ArrayBuffer(84 + triCount * 50)
  const view = new DataView(buffer)
  const header = 'STL Viewer sample'
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0)
  }
  view.setUint32(80, triCount, true)

  let offset = 84
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const cb = new THREE.Vector3()
  const ab = new THREE.Vector3()

  for (let i = 0; i < triCount; i++) {
    a.fromBufferAttribute(pos, i * 3)
    b.fromBufferAttribute(pos, i * 3 + 1)
    c.fromBufferAttribute(pos, i * 3 + 2)

    cb.subVectors(c, b)
    ab.subVectors(a, b)
    cb.cross(ab).normalize()

    view.setFloat32(offset, cb.x, true)
    view.setFloat32(offset + 4, cb.y, true)
    view.setFloat32(offset + 8, cb.z, true)
    offset += 12

    for (const v of [a, b, c]) {
      view.setFloat32(offset, v.x, true)
      view.setFloat32(offset + 4, v.y, true)
      view.setFloat32(offset + 8, v.z, true)
      offset += 12
    }
    view.setUint16(offset, 0, true)
    offset += 2
  }

  if (nonIndexed !== geometry) nonIndexed.dispose()
  return buffer
}

/** Build a minimal ASCII STL string for tests / fixtures. */
export function buildAsciiStlTriangle(
  verts: [[number, number, number], [number, number, number], [number, number, number]],
  normal: [number, number, number] = [0, 0, 1],
  name = 'test',
): string {
  const [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]] = verts
  const [nx, ny, nz] = normal
  return [
    `solid ${name}`,
    `  facet normal ${nx} ${ny} ${nz}`,
    '    outer loop',
    `      vertex ${x0} ${y0} ${z0}`,
    `      vertex ${x1} ${y1} ${z1}`,
    `      vertex ${x2} ${y2} ${z2}`,
    '    endloop',
    '  endfacet',
    `endsolid ${name}`,
    '',
  ].join('\n')
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatBounds(bounds: ModelBounds): string {
  const f = (n: number) => {
    if (!Number.isFinite(n)) return '0'
    if (Math.abs(n) >= 1000) return n.toExponential(2)
    if (Math.abs(n) >= 100) return n.toFixed(1)
    if (Math.abs(n) < 0.01 && n !== 0) return n.toExponential(2)
    return n.toFixed(2)
  }
  return `${f(bounds.x)} × ${f(bounds.y)} × ${f(bounds.z)}`
}

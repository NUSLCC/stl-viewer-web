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
  // Binary STL starts with an 80-byte header; ASCII starts with "solid"
  let text = ''
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i]
    if (c === 0) return false
    text += String.fromCharCode(c)
  }
  if (!/^\s*solid[\s\n\r]/i.test(text)) return false

  // Heuristic: if declared triangle count matches binary layout, treat as binary
  // even when header contains the word "solid"
  if (buffer.byteLength >= 84) {
    const view = new DataView(buffer)
    const triCount = view.getUint32(80, true)
    const expected = 84 + triCount * 50
    if (triCount > 0 && expected === buffer.byteLength) return false
  }
  return true
}

function parseAsciiStl(text: string): THREE.BufferGeometry {
  const vertices: number[] = []
  const normals: number[] = []

  const facetRe =
    /facet\s+normal\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)([\s\S]*?)endfacet/gi
  const vertexRe = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi

  let facetMatch: RegExpExecArray | null
  while ((facetMatch = facetRe.exec(text)) !== null) {
    const nx = parseFloat(facetMatch[1])
    const ny = parseFloat(facetMatch[2])
    const nz = parseFloat(facetMatch[3])
    const body = facetMatch[4]

    const verts: number[] = []
    let vMatch: RegExpExecArray | null
    vertexRe.lastIndex = 0
    while ((vMatch = vertexRe.exec(body)) !== null) {
      verts.push(parseFloat(vMatch[1]), parseFloat(vMatch[2]), parseFloat(vMatch[3]))
    }

    if (verts.length < 9) continue

    // Fan-triangulate if a facet somehow has more than 3 vertices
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

      const hasNormal = Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)
      const nLen = hasNormal ? Math.hypot(nx, ny, nz) : 0
      if (nLen > 1e-8) {
        const nnx = nx / nLen
        const nny = ny / nLen
        const nnz = nz / nLen
        for (let k = 0; k < 3; k++) normals.push(nnx, nny, nnz)
      } else {
        const ax = verts[i1] - verts[i0]
        const ay = verts[i1 + 1] - verts[i0 + 1]
        const az = verts[i1 + 2] - verts[i0 + 2]
        const bx = verts[i2] - verts[i0]
        const by = verts[i2 + 1] - verts[i0 + 1]
        const bz = verts[i2 + 2] - verts[i0 + 2]
        let cx = ay * bz - az * by
        let cy = az * bx - ax * bz
        let cz = ax * by - ay * bx
        const len = Math.hypot(cx, cy, cz) || 1
        cx /= len
        cy /= len
        cz /= len
        for (let k = 0; k < 3; k++) normals.push(cx, cy, cz)
      }
    }
  }

  // Fallback: looser vertex scan if facet regex failed
  if (vertices.length === 0) {
    const looseVerts: number[] = []
    const vOnly = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi
    let m: RegExpExecArray | null
    while ((m = vOnly.exec(text)) !== null) {
      looseVerts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]))
    }
    for (let i = 0; i + 8 < looseVerts.length; i += 9) {
      vertices.push(...looseVerts.slice(i, i + 9))
      const ax = looseVerts[i + 3] - looseVerts[i]
      const ay = looseVerts[i + 4] - looseVerts[i + 1]
      const az = looseVerts[i + 5] - looseVerts[i + 2]
      const bx = looseVerts[i + 6] - looseVerts[i]
      const by = looseVerts[i + 7] - looseVerts[i + 1]
      const bz = looseVerts[i + 8] - looseVerts[i + 2]
      let cx = ay * bz - az * by
      let cy = az * bx - ax * bz
      let cz = ax * by - ay * bx
      const len = Math.hypot(cx, cy, cz) || 1
      cx /= len
      cy /= len
      cz /= len
      for (let k = 0; k < 3; k++) normals.push(cx, cy, cz)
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
  const expected = 84 + triCount * 50
  if (expected > buffer.byteLength) {
    throw new Error('Binary STL truncated')
  }

  const vertices = new Float32Array(triCount * 9)
  const normals = new Float32Array(triCount * 9)

  let offset = 84
  let vIdx = 0
  let nIdx = 0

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
    offset += 2 // attribute byte count

    vertices[vIdx++] = v0x
    vertices[vIdx++] = v0y
    vertices[vIdx++] = v0z
    vertices[vIdx++] = v1x
    vertices[vIdx++] = v1y
    vertices[vIdx++] = v1z
    vertices[vIdx++] = v2x
    vertices[vIdx++] = v2y
    vertices[vIdx++] = v2z

    const nLen = Math.hypot(nx, ny, nz)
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
      const len = Math.hypot(nx, ny, nz) || 1
      nx /= len
      ny /= len
      nz /= len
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
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  return geometry
}

export function computeBounds(geometry: THREE.BufferGeometry): ModelBounds {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  return {
    x: box.max.x - box.min.x,
    y: box.max.y - box.min.y,
    z: box.max.z - box.min.z,
  }
}

export function centerGeometry(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const center = new THREE.Vector3()
  box.getCenter(center)
  geometry.translate(-center.x, -center.y, -center.z)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
}

/**
 * Uniformly scale a centered geometry so its largest AABB extent equals
 * `targetMaxExtent`. Keeps tiny/huge STLs at a comfortable display size.
 * Returns the applied scale factor (1 if already sized / empty).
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
  if (!Number.isFinite(maxExtent) || maxExtent < 1e-12) return 1
  const scale = targetMaxExtent / maxExtent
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
  const format: StlFormat = isAsciiStl(buffer) ? 'ASCII' : 'Binary'
  let geometry: THREE.BufferGeometry

  if (format === 'ASCII') {
    const decoder = new TextDecoder('utf-8', { fatal: false })
    const text = decoder.decode(buffer)
    geometry = parseAsciiStl(text)
  } else {
    geometry = parseBinaryStl(buffer)
  }

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals()
  }

  centerGeometry(geometry)
  const { triangleCount, vertexCount } = geometryStats(geometry)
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

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatBounds(bounds: ModelBounds): string {
  const f = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(1) : n.toFixed(2))
  return `${f(bounds.x)} × ${f(bounds.y)} × ${f(bounds.z)}`
}

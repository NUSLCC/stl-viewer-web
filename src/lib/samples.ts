import * as THREE from 'three'
import type { ModelMetadata, SampleId } from '../types'
import {
  centerGeometry,
  computeBounds,
  geometryStats,
  geometryToBinaryStl,
  normalizeForDisplay,
} from './stl'

export interface SampleModel {
  id: SampleId
  label: string
  geometry: THREE.BufferGeometry
  metadata: ModelMetadata
}

function mergeGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []

  for (const g of geometries) {
    const nonIndexed = g.index ? g.toNonIndexed() : g
    if (!nonIndexed.getAttribute('normal')) nonIndexed.computeVertexNormals()
    const pos = nonIndexed.getAttribute('position')
    const nrm = nonIndexed.getAttribute('normal')
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i))
    }
    if (nonIndexed !== g) nonIndexed.dispose()
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return out
}

/** Involute-ish spur gear silhouette extruded into a printable solid. */
function buildGearGeometry(
  teeth = 18,
  outerR = 1.15,
  rootR = 0.88,
  hubR = 0.34,
  holeR = 0.16,
  height = 0.32,
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const pointsPerTooth = 6

  for (let i = 0; i < teeth * pointsPerTooth; i++) {
    const tooth = Math.floor(i / pointsPerTooth)
    const phase = (i % pointsPerTooth) / pointsPerTooth
    const baseAngle = (tooth / teeth) * Math.PI * 2
    const toothSpan = (Math.PI * 2) / teeth

    let r: number
    let local = phase
    if (local < 0.18) {
      r = rootR + (outerR - rootR) * (local / 0.18)
      local = local
    } else if (local < 0.42) {
      r = outerR
    } else if (local < 0.6) {
      r = outerR - (outerR - rootR) * ((local - 0.42) / 0.18)
    } else {
      r = rootR
    }

    const angle = baseAngle + phase * toothSpan
    const x = Math.cos(angle) * r
    const y = Math.sin(angle) * r
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()

  const hole = new THREE.Path()
  hole.absarc(0, 0, holeR, 0, Math.PI * 2, true)
  shape.holes.push(hole)

  const body = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 3,
  })

  const hub = new THREE.CylinderGeometry(hubR, hubR, height * 1.12, 40)
  hub.rotateX(Math.PI / 2)
  hub.translate(0, 0, height / 2)

  const bodyMesh = new THREE.Mesh(body)
  const hubMesh = new THREE.Mesh(hub)
  const group = new THREE.Group()
  group.add(bodyMesh, hubMesh)
  group.updateMatrixWorld(true)

  const geos: THREE.BufferGeometry[] = []
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh
      const g = mesh.geometry.clone()
      g.applyMatrix4(mesh.matrixWorld)
      geos.push(g)
    }
  })

  const merged = mergeGeometries(geos)
  geos.forEach((g) => g.dispose())
  body.dispose()
  hub.dispose()
  merged.rotateX(-Math.PI / 2)
  return merged
}

function prepareSample(
  id: SampleId,
  label: string,
  geometry: THREE.BufferGeometry,
): SampleModel {
  centerGeometry(geometry)
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()

  const stl = geometryToBinaryStl(geometry)
  const { triangleCount, vertexCount } = geometryStats(geometry)
  const bounds = computeBounds(geometry)
  normalizeForDisplay(geometry)

  const metadata: ModelMetadata = {
    name: label,
    triangleCount,
    vertexCount,
    bounds,
    format: 'Binary',
    fileSize: stl.byteLength,
  }

  return { id, label, geometry, metadata }
}

let cache: Record<SampleId, SampleModel> | null = null

export function getSample(id: SampleId): SampleModel {
  if (!cache) {
    cache = {
      gear: prepareSample('gear', 'Gear', buildGearGeometry()),
      'torus-knot': prepareSample(
        'torus-knot',
        'Torus Knot',
        new THREE.TorusKnotGeometry(0.72, 0.24, 200, 32, 2, 3),
      ),
      icosahedron: prepareSample(
        'icosahedron',
        'Icosahedron',
        new THREE.IcosahedronGeometry(1, 1),
      ),
    }
  }
  const sample = cache[id]
  return {
    ...sample,
    geometry: sample.geometry.clone(),
    metadata: { ...sample.metadata },
  }
}

export const SAMPLE_OPTIONS: { id: SampleId; label: string }[] = [
  { id: 'gear', label: 'Gear' },
  { id: 'torus-knot', label: 'Torus Knot' },
  { id: 'icosahedron', label: 'Icosahedron' },
]

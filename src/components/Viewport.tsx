import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  BACKGROUND_PRESETS,
  createMaterial,
} from '../lib/materials'
import type { DisplaySettings, RenderMode } from '../types'

export interface ViewportHandle {
  resetCamera: () => void
  fitToModel: () => void
}

interface ViewportProps {
  geometry: THREE.BufferGeometry | null
  settings: DisplaySettings
  onReady?: (handle: ViewportHandle) => void
}

function applyRenderMode(
  solid: THREE.Mesh,
  wire: THREE.LineSegments,
  mode: RenderMode,
) {
  const mat = solid.material as THREE.MeshStandardMaterial
  if (mode === 'wireframe') {
    solid.visible = true
    mat.wireframe = true
    wire.visible = false
  } else if (mode === 'solid+wire') {
    solid.visible = true
    mat.wireframe = false
    wire.visible = true
  } else {
    solid.visible = true
    mat.wireframe = false
    wire.visible = false
  }
}

/** Fit camera + OrbitControls limits to a model radius (display units). */
function frameCameraToRadius(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  radius: number,
) {
  const safeRadius = Math.max(radius, 1e-4)
  const fitDist =
    (safeRadius * 2.35) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))

  // Allow zooming well past the initial frame in both directions
  controls.minDistance = Math.max(safeRadius * 0.02, fitDist * 0.01)
  controls.maxDistance = Math.max(fitDist * 40, safeRadius * 80)

  const dir = new THREE.Vector3(1, 0.72, 1).normalize()
  camera.position.copy(dir.multiplyScalar(fitDist))
  controls.target.set(0, 0, 0)
  controls.update()

  camera.near = Math.max(fitDist / 1000, safeRadius * 0.0005, 1e-4)
  camera.far = Math.max(controls.maxDistance * 4, fitDist * 100, safeRadius * 200)
  camera.updateProjectionMatrix()

  return { fitDist, safeRadius }
}

function makeGrid(
  size: number,
  centerColor: number,
  gridColor: number,
  opacity: number,
): THREE.GridHelper {
  const grid = new THREE.GridHelper(size, 32, centerColor, gridColor)
  const mats = Array.isArray(grid.material) ? grid.material : [grid.material]
  mats.forEach((m) => {
    m.transparent = true
    m.opacity = opacity
  })
  return grid
}

export function Viewport({ geometry, settings, onReady }: ViewportProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    solid: THREE.Mesh
    wire: THREE.LineSegments
    grid: THREE.GridHelper
    material: THREE.MeshStandardMaterial
    wireMaterial: THREE.LineBasicMaterial
    animId: number
    disposed: boolean
    modelRadius: number
  } | null>(null)

  // Init scene once
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const scene = new THREE.Scene()
    const bg = BACKGROUND_PRESETS[settings.background]
    scene.background = new THREE.Color(bg.color)

    const camera = new THREE.PerspectiveCamera(
      45,
      mount.clientWidth / Math.max(mount.clientHeight, 1),
      0.01,
      2000,
    )
    camera.position.set(2.4, 1.8, 2.8)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    mount.appendChild(renderer.domElement)

    const ambient = new THREE.AmbientLight(0xffffff, 0.35)
    scene.add(ambient)

    const key = new THREE.DirectionalLight(0xfff4e8, 1.35)
    key.position.set(4, 6, 3)
    scene.add(key)

    const fill = new THREE.DirectionalLight(0xb8d0ff, 0.55)
    fill.position.set(-4, 2, -2)
    scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffffff, 0.45)
    rim.position.set(-1, 3, 5)
    scene.add(rim)

    const hemi = new THREE.HemisphereLight(0xdde6f5, 0x1a1c22, 0.35)
    scene.add(hemi)

    const material = createMaterial(settings.material)
    const solid = new THREE.Mesh(new THREE.BufferGeometry(), material)
    scene.add(solid)

    const wireMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      depthTest: true,
    })
    const wire = new THREE.LineSegments(new THREE.BufferGeometry(), wireMaterial)
    scene.add(wire)

    const grid = makeGrid(8, bg.gridCenter, bg.gridColor, 0.55)
    grid.visible = settings.showGrid
    scene.add(grid)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.rotateSpeed = 0.85
    controls.zoomSpeed = 1.1
    controls.panSpeed = 0.7
    controls.enablePan = true
    controls.enableZoom = true
    controls.zoomToCursor = false
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    }
    // Generous defaults; reframed per model on load
    controls.minDistance = 0.05
    controls.maxDistance = 500
    controls.target.set(0, 0, 0)

    // Ensure wheel zoom works even if a prior pointer gesture left controls
    // in a non-NONE state (OrbitControls ignores wheel unless state is NONE).
    const resetControlsState = () => {
      const c = controls as unknown as { state: number }
      if (c.state !== -1 /* NONE */) {
        c.state = -1
      }
    }
    window.addEventListener('pointerup', resetControlsState)
    window.addEventListener('pointercancel', resetControlsState)
    window.addEventListener('blur', resetControlsState)

    const fitToModel = () => {
      const g = solid.geometry
      g.computeBoundingSphere()
      const sphere = g.boundingSphere
      if (!sphere || sphere.radius === 0) return
      if (stateRef.current) stateRef.current.modelRadius = sphere.radius
      frameCameraToRadius(camera, controls, sphere.radius)
    }

    const handle: ViewportHandle = { resetCamera: fitToModel, fitToModel }
    onReady?.(handle)

    let animId = 0
    const tick = () => {
      if (stateRef.current?.disposed) return
      animId = requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    const onResize = () => {
      if (!mount) return
      const w = mount.clientWidth
      const h = Math.max(mount.clientHeight, 1)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(mount)

    stateRef.current = {
      renderer,
      scene,
      camera,
      controls,
      solid,
      wire,
      grid,
      material,
      wireMaterial,
      animId,
      disposed: false,
      modelRadius: 1,
    }

    // Debug/test bridge for wheel-zoom verification (safe no-op for users)
    ;(window as unknown as { __stlViewer?: unknown }).__stlViewer = {
      snapshot: () => {
        const s = stateRef.current
        if (!s) return null
        const distance = s.camera.position.distanceTo(s.controls.target)
        return {
          distance,
          minDistance: s.controls.minDistance,
          maxDistance: s.controls.maxDistance,
          enableZoom: s.controls.enableZoom,
          enabled: s.controls.enabled,
          state: (s.controls as unknown as { state: number }).state,
          near: s.camera.near,
          far: s.camera.far,
          target: s.controls.target.toArray(),
          position: s.camera.position.toArray(),
          modelRadius: s.modelRadius,
        }
      },
      frame: () => {
        const s = stateRef.current
        if (!s) return
        const g = s.solid.geometry
        g.computeBoundingSphere()
        const r = g.boundingSphere?.radius ?? 1
        s.modelRadius = r
        frameCameraToRadius(s.camera, s.controls, r)
      },
    }

    applyRenderMode(solid, wire, settings.renderMode)

    return () => {
      if (stateRef.current) stateRef.current.disposed = true
      cancelAnimationFrame(animId)
      ro.disconnect()
      window.removeEventListener('pointerup', resetControlsState)
      window.removeEventListener('pointercancel', resetControlsState)
      window.removeEventListener('blur', resetControlsState)
      controls.dispose()
      material.dispose()
      wireMaterial.dispose()
      wire.geometry.dispose()
      const gMats = Array.isArray(grid.material) ? grid.material : [grid.material]
      gMats.forEach((m) => m.dispose())
      grid.geometry.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement)
      }
      const w = window as unknown as { __stlViewer?: unknown }
      if (w.__stlViewer) delete w.__stlViewer
      stateRef.current = null
    }
  }, [])

  // Geometry updates
  useEffect(() => {
    const state = stateRef.current
    if (!state || !geometry) return

    const prevWire = state.wire.geometry

    state.solid.geometry = geometry
    const edges = new THREE.WireframeGeometry(geometry)
    state.wire.geometry = edges
    prevWire.dispose()

    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const box = geometry.boundingBox
    const sphere = geometry.boundingSphere
    const radius = sphere && sphere.radius > 0 ? sphere.radius : 1
    state.modelRadius = radius

    frameCameraToRadius(state.camera, state.controls, radius)

    // Rebuild grid sized to the model while preserving visibility / theme colors
    const oldGrid = state.grid
    const visible = oldGrid.visible
    const oldMats = Array.isArray(oldGrid.material) ? oldGrid.material : [oldGrid.material]
    const centerColor =
      ((oldMats[0] as THREE.LineBasicMaterial | undefined)?.color?.getHex?.() as
        | number
        | undefined) ?? BACKGROUND_PRESETS['dark-studio'].gridCenter
    const gridColor =
      ((oldMats[1] as THREE.LineBasicMaterial | undefined)?.color?.getHex?.() as
        | number
        | undefined) ?? BACKGROUND_PRESETS['dark-studio'].gridColor
    const opacity = (oldMats[0] as THREE.Material).opacity ?? 0.55

    state.scene.remove(oldGrid)
    oldMats.forEach((m) => m.dispose())
    oldGrid.geometry.dispose()

    const grid = makeGrid(Math.max(radius * 8, 4), centerColor, gridColor, opacity)
    if (box) grid.position.y = box.min.y - radius * 0.002
    grid.visible = visible
    state.scene.add(grid)
    state.grid = grid
  }, [geometry])

  // Settings updates
  useEffect(() => {
    const state = stateRef.current
    if (!state) return

    const next = createMaterial(settings.material)
    state.solid.material = next
    state.material.dispose()
    state.material = next
    applyRenderMode(state.solid, state.wire, settings.renderMode)

    const isDark = settings.background === 'dark-studio'
    state.wireMaterial.color.set(isDark ? 0xd8e2f0 : 0x243044)
    state.wireMaterial.opacity = 0.22

    const bg = BACKGROUND_PRESETS[settings.background]
    state.scene.background = new THREE.Color(bg.color)

    const oldGrid = state.grid
    const y = oldGrid.position.y
    state.scene.remove(oldGrid)
    const oldMats = Array.isArray(oldGrid.material) ? oldGrid.material : [oldGrid.material]
    oldMats.forEach((m) => m.dispose())
    oldGrid.geometry.dispose()

    const gridSize = Math.max(state.modelRadius * 8, 4)
    const grid = makeGrid(gridSize, bg.gridCenter, bg.gridColor, isDark ? 0.55 : 0.7)
    grid.position.y = y
    grid.visible = settings.showGrid
    state.scene.add(grid)
    state.grid = grid
  }, [
    settings.renderMode,
    settings.material,
    settings.background,
    settings.showGrid,
  ])

  // Keep handle callbacks fresh
  useEffect(() => {
    const state = stateRef.current
    if (!state || !onReady) return
    const fitToModel = () => {
      const g = state.solid.geometry
      g.computeBoundingSphere()
      const sphere = g.boundingSphere
      if (!sphere || sphere.radius === 0) return
      state.modelRadius = sphere.radius
      frameCameraToRadius(state.camera, state.controls, sphere.radius)
    }
    onReady({ resetCamera: fitToModel, fitToModel })
  }, [onReady, geometry])

  return <div className="viewport" ref={mountRef} aria-label="3D viewport" />
}

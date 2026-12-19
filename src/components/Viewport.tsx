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
      500,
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

    // Studio three-point lighting + soft ambient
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

    const grid = new THREE.GridHelper(8, 32, bg.gridCenter, bg.gridColor)
    grid.position.y = 0
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material]
    gridMats.forEach((m) => {
      m.transparent = true
      m.opacity = 0.55
    })
    grid.visible = settings.showGrid
    scene.add(grid)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.rotateSpeed = 0.85
    controls.zoomSpeed = 0.95
    controls.panSpeed = 0.7
    controls.enablePan = true
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    }
    controls.minDistance = 0.15
    controls.maxDistance = 80
    controls.target.set(0, 0, 0)

    const fitToModel = () => {
      const g = solid.geometry
      g.computeBoundingSphere()
      const sphere = g.boundingSphere
      if (!sphere || sphere.radius === 0) return

      const dist =
        (sphere.radius * 2.35) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))
      const dir = new THREE.Vector3(1, 0.72, 1).normalize()
      camera.position.copy(dir.multiplyScalar(dist))
      controls.target.set(0, 0, 0)
      controls.update()
      camera.near = Math.max(dist / 200, 0.001)
      camera.far = dist * 40
      camera.updateProjectionMatrix()
    }

    const resetCamera = () => fitToModel()

    const handle: ViewportHandle = { resetCamera, fitToModel }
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
    }

    applyRenderMode(solid, wire, settings.renderMode)

    return () => {
      if (stateRef.current) stateRef.current.disposed = true
      cancelAnimationFrame(animId)
      ro.disconnect()
      controls.dispose()
      material.dispose()
      wireMaterial.dispose()
      // App owns the model BufferGeometry; only dispose the placeholder / edges
      wire.geometry.dispose()
      const gMats = Array.isArray(grid.material) ? grid.material : [grid.material]
      gMats.forEach((m) => m.dispose())
      grid.geometry.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement)
      }
      stateRef.current = null
    }
  }, [])

  // Geometry updates
  useEffect(() => {
    const state = stateRef.current
    if (!state || !geometry) return

    const prevWire = state.wire.geometry

    state.solid.geometry = geometry
    // Full triangle edges for Solid + Wire overlay (EdgesGeometry hides smooth surfaces)
    const edges = new THREE.WireframeGeometry(geometry)
    state.wire.geometry = edges
    prevWire.dispose()

    // Place grid under model
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    if (box) {
      state.grid.position.y = box.min.y - 0.002
    }

    // Fit camera
    geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere
    if (sphere && sphere.radius > 0) {
      const { camera, controls } = state
      const dist =
        (sphere.radius * 2.35) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))
      const dir = new THREE.Vector3(1, 0.72, 1).normalize()
      camera.position.copy(dir.multiplyScalar(dist))
      controls.target.set(0, 0, 0)
      controls.update()
      camera.near = Math.max(dist / 200, 0.001)
      camera.far = dist * 40
      camera.updateProjectionMatrix()
    }
  }, [geometry])

  // Settings updates
  useEffect(() => {
    const state = stateRef.current
    if (!state) return

    // Material preset (recreate first, then apply render mode so wireframe sticks)
    const next = createMaterial(settings.material)
    state.solid.material = next
    state.material.dispose()
    state.material = next
    applyRenderMode(state.solid, state.wire, settings.renderMode)

    // Wire color adapts to background
    const isDark = settings.background === 'dark-studio'
    state.wireMaterial.color.set(isDark ? 0xd8e2f0 : 0x243044)
    state.wireMaterial.opacity = 0.22

    // Background + grid colors
    const bg = BACKGROUND_PRESETS[settings.background]
    state.scene.background = new THREE.Color(bg.color)

    const oldGrid = state.grid
    const y = oldGrid.position.y
    state.scene.remove(oldGrid)
    const oldMats = Array.isArray(oldGrid.material) ? oldGrid.material : [oldGrid.material]
    oldMats.forEach((m) => m.dispose())
    oldGrid.geometry.dispose()
    const grid = new THREE.GridHelper(8, 32, bg.gridCenter, bg.gridColor)
    grid.position.y = y
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material]
    gridMats.forEach((m) => {
      m.transparent = true
      m.opacity = isDark ? 0.55 : 0.7
    })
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
      const { camera, controls } = state
      const dist =
        (sphere.radius * 2.35) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))
      const dir = new THREE.Vector3(1, 0.72, 1).normalize()
      camera.position.copy(dir.multiplyScalar(dist))
      controls.target.set(0, 0, 0)
      controls.update()
    }
    onReady({ resetCamera: fitToModel, fitToModel })
  }, [onReady, geometry])

  return <div className="viewport" ref={mountRef} aria-label="3D viewport" />
}

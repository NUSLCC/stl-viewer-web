import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { DisplayPanel } from './components/DisplayPanel'
import { InfoHud } from './components/InfoHud'
import { Viewport, type ViewportHandle } from './components/Viewport'
import { getSample } from './lib/samples'
import { parseStlBuffer } from './lib/stl'
import type { DisplaySettings, ModelMetadata, SampleId } from './types'
import './App.css'

const DEFAULT_SETTINGS: DisplaySettings = {
  renderMode: 'solid',
  material: 'studio-gray',
  background: 'dark-studio',
  showGrid: true,
  showInfo: true,
}

export default function App() {
  const [settings, setSettings] = useState<DisplaySettings>(DEFAULT_SETTINGS)
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null)
  const [metadata, setMetadata] = useState<ModelMetadata | null>(null)
  const [activeSample, setActiveSample] = useState<SampleId | null>('torus-knot')
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const viewportRef = useRef<ViewportHandle | null>(null)
  const geometryRef = useRef<THREE.BufferGeometry | null>(null)

  const replaceGeometry = useCallback((next: THREE.BufferGeometry) => {
    const prev = geometryRef.current
    if (prev && prev !== next) {
      prev.dispose()
    }
    geometryRef.current = next
    setGeometry(next)
  }, [])

  // Dispose the last model on unmount
  useEffect(() => {
    return () => {
      geometryRef.current?.dispose()
      geometryRef.current = null
    }
  }, [])

  const loadSample = useCallback(
    (id: SampleId) => {
      setError(null)
      const sample = getSample(id)
      replaceGeometry(sample.geometry)
      setMetadata(sample.metadata)
      setActiveSample(id)
    },
    [replaceGeometry],
  )

  const loadFile = useCallback(
    async (file: File) => {
      setError(null)
      try {
        const buffer = await file.arrayBuffer()
        const name = file.name.replace(/\.stl$/i, '') || file.name
        const parsed = parseStlBuffer(buffer, name)
        replaceGeometry(parsed.geometry)
        setMetadata(parsed.metadata)
        setActiveSample(null)
      } catch (err) {
        console.error(err)
        setError(err instanceof Error ? err.message : 'Failed to parse STL')
      }
    },
    [replaceGeometry],
  )

  // Default sample on launch
  useEffect(() => {
    loadSample('torus-knot')
  }, [loadSample])

  const onReady = useCallback((handle: ViewportHandle) => {
    viewportRef.current = handle
  }, [])

  const patchSettings = useCallback((patch: Partial<DisplaySettings>) => {
    setSettings((s) => ({ ...s, ...patch }))
  }, [])

  // Desktop drag-and-drop
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault()
      if (e.dataTransfer?.types.includes('Files')) setDragging(true)
    }
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragging(false)
    }
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      setDragging(false)
      const file = e.dataTransfer?.files?.[0]
      if (file && /\.stl$/i.test(file.name)) void loadFile(file)
      else if (file) setError('Please drop a .stl file')
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [loadFile])

  // Forward wheel events from HUD overlays to the WebGL canvas so zoom
  // always reaches OrbitControls (the Display panel otherwise sits on top of
  // the model and swallows scroll-wheel zoom entirely).
  useEffect(() => {
    const onWheelCapture = (e: WheelEvent) => {
      const canvas = document.querySelector(
        '.viewport canvas',
      ) as HTMLCanvasElement | null
      if (!canvas) return

      const target = e.target
      if (!(target instanceof Element)) return
      if (target === canvas || canvas.contains(target)) return
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return
      }

      // Only redirect overlay/UI wheels — ignore unrelated page chrome
      if (!target.closest('.display-panel, .info-hud, .brand-bar, .toast')) {
        return
      }

      // If the panel's scroll region can still consume this wheel, let it scroll
      const scrollRegion = target.closest('.display-panel__scroll')
      if (scrollRegion instanceof HTMLElement) {
        const { scrollTop, scrollHeight, clientHeight } = scrollRegion
        const canScrollUp = scrollTop > 0
        const canScrollDown = scrollTop + clientHeight < scrollHeight - 1
        if ((e.deltaY < 0 && canScrollUp) || (e.deltaY > 0 && canScrollDown)) {
          return
        }
      }

      e.preventDefault()
      e.stopPropagation()
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaZ: e.deltaZ,
          deltaMode: e.deltaMode,
          clientX: e.clientX,
          clientY: e.clientY,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
          bubbles: true,
          cancelable: true,
        }),
      )
    }

    document.addEventListener('wheel', onWheelCapture, {
      passive: false,
      capture: true,
    })
    return () => {
      document.removeEventListener('wheel', onWheelCapture, true)
    }
  }, [])

  const isDark = settings.background === 'dark-studio'

  return (
    <div className={`app ${isDark ? 'theme-dark' : 'theme-light'}`}>
      <Viewport geometry={geometry} settings={settings} onReady={onReady} />

      <header className="brand-bar">
        <div className="brand-bar__mark" aria-hidden />
        <span className="brand-bar__name">STL Viewer</span>
      </header>

      <InfoHud metadata={metadata} visible={settings.showInfo} />

      <DisplayPanel
        settings={settings}
        activeSample={activeSample}
        onSettingsChange={patchSettings}
        onSample={loadSample}
        onResetCamera={() => viewportRef.current?.resetCamera()}
        onOpenFile={(file) => void loadFile(file)}
      />

      {dragging && (
        <div className="drop-overlay" role="status">
          <p>Drop STL to open</p>
        </div>
      )}

      {error && (
        <div className="toast toast--error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </div>
  )
}

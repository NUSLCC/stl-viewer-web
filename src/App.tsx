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
    if (geometryRef.current && geometryRef.current !== next) {
      geometryRef.current.dispose()
    }
    geometryRef.current = next
    setGeometry(next)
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

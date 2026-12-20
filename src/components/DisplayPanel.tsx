import { useId, useRef, useState } from 'react'
import { SAMPLE_OPTIONS } from '../lib/samples'
import { BACKGROUND_PRESETS, MATERIAL_PRESETS } from '../lib/materials'
import type {
  BackgroundPreset,
  DisplaySettings,
  MaterialPreset,
  RenderMode,
  SampleId,
} from '../types'

interface DisplayPanelProps {
  settings: DisplaySettings
  activeSample: SampleId | null
  onSettingsChange: (patch: Partial<DisplaySettings>) => void
  onSample: (id: SampleId) => void
  onResetCamera: () => void
  onOpenFile: (file: File) => void
}

const RENDER_MODES: { id: RenderMode; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'solid+wire', label: 'Solid + Wire' },
]

export function DisplayPanel({
  settings,
  activeSample,
  onSettingsChange,
  onSample,
  onResetCamera,
  onOpenFile,
}: DisplayPanelProps) {
  const [open, setOpen] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const panelId = useId()

  const pickFile = () => fileRef.current?.click()

  return (
    <div className={`display-panel ${open ? 'is-open' : 'is-collapsed'}`}>
      <button
        type="button"
        className="display-panel__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span>Display</span>
        <span className="display-panel__chevron" aria-hidden>
          {open ? '▾' : '▴'}
        </span>
      </button>

      <div id={panelId} className="display-panel__shell" hidden={!open}>
        <div className="display-panel__scroll">
          <section className="display-panel__section">
            <h2>Render</h2>
            <div className="segmented" role="group" aria-label="Render mode">
              {RENDER_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={settings.renderMode === m.id ? 'is-active' : ''}
                  onClick={() => onSettingsChange({ renderMode: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </section>

          <section className="display-panel__section">
            <h2>Material</h2>
            <div className="chip-row" role="group" aria-label="Material preset">
              {(Object.keys(MATERIAL_PRESETS) as MaterialPreset[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`chip ${settings.material === id ? 'is-active' : ''}`}
                  onClick={() => onSettingsChange({ material: id })}
                >
                  {MATERIAL_PRESETS[id].label}
                </button>
              ))}
            </div>
          </section>

          <section className="display-panel__section">
            <h2>Background</h2>
            <div className="segmented" role="group" aria-label="Background">
              {(Object.keys(BACKGROUND_PRESETS) as BackgroundPreset[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={settings.background === id ? 'is-active' : ''}
                  onClick={() => onSettingsChange({ background: id })}
                >
                  {BACKGROUND_PRESETS[id].label}
                </button>
              ))}
            </div>
          </section>

          <section className="display-panel__section display-panel__toggles">
            <label className="toggle">
              <input
                type="checkbox"
                checked={settings.showGrid}
                onChange={(e) => onSettingsChange({ showGrid: e.target.checked })}
              />
              <span>Grid</span>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={settings.showInfo}
                onChange={(e) => onSettingsChange({ showInfo: e.target.checked })}
              />
              <span>Info</span>
            </label>
          </section>

          <section className="display-panel__section">
            <h2>Samples</h2>
            <div className="chip-row" role="group" aria-label="Sample models">
              {SAMPLE_OPTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`chip ${activeSample === s.id ? 'is-active' : ''}`}
                  onClick={() => onSample(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </section>
        </div>

        <section className="display-panel__actions">
          <button type="button" className="btn btn--ghost" onClick={onResetCamera}>
            Reset Camera
          </button>
          <button type="button" className="btn btn--primary" onClick={pickFile}>
            Open STL
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".stl,model/stl,application/sla"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onOpenFile(file)
              e.target.value = ''
            }}
          />
        </section>
      </div>
    </div>
  )
}

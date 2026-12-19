import type { ModelMetadata } from '../types'
import { formatBounds, formatBytes } from '../lib/stl'

interface InfoHudProps {
  metadata: ModelMetadata | null
  visible: boolean
}

export function InfoHud({ metadata, visible }: InfoHudProps) {
  if (!visible || !metadata) return null

  return (
    <aside className="info-hud" aria-label="Model information">
      <h1 className="info-hud__title">{metadata.name}</h1>
      <dl className="info-hud__meta">
        <div>
          <dt>Triangles</dt>
          <dd>{metadata.triangleCount.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Vertices</dt>
          <dd>{metadata.vertexCount.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Bounds</dt>
          <dd>{formatBounds(metadata.bounds)}</dd>
        </div>
        <div>
          <dt>Format</dt>
          <dd>{metadata.format}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{formatBytes(metadata.fileSize)}</dd>
        </div>
      </dl>
    </aside>
  )
}

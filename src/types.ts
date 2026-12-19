export type StlFormat = 'ASCII' | 'Binary'

export type RenderMode = 'solid' | 'wireframe' | 'solid+wire'

export type MaterialPreset =
  | 'studio-gray'
  | 'metallic-silver'
  | 'cobalt-blue'
  | 'warm-terracotta'

export type BackgroundPreset = 'dark-studio' | 'light-studio'

export type SampleId = 'gear' | 'torus-knot' | 'icosahedron'

export interface ModelBounds {
  x: number
  y: number
  z: number
}

export interface ModelMetadata {
  name: string
  triangleCount: number
  vertexCount: number
  bounds: ModelBounds
  format: StlFormat | 'Geometry'
  fileSize: number
}

export interface DisplaySettings {
  renderMode: RenderMode
  material: MaterialPreset
  background: BackgroundPreset
  showGrid: boolean
  showInfo: boolean
}

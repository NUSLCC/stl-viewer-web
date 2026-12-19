import * as THREE from 'three'
import type { BackgroundPreset, MaterialPreset } from '../types'

export interface MaterialConfig {
  color: number
  metalness: number
  roughness: number
  envMapIntensity?: number
}

export const MATERIAL_PRESETS: Record<
  MaterialPreset,
  { label: string; config: MaterialConfig }
> = {
  'studio-gray': {
    label: 'Studio Gray',
    config: { color: 0x9aa3ad, metalness: 0.18, roughness: 0.42 },
  },
  'metallic-silver': {
    label: 'Metallic Silver',
    config: { color: 0xc9d0d8, metalness: 0.92, roughness: 0.22 },
  },
  'cobalt-blue': {
    label: 'Cobalt Blue',
    config: { color: 0x3a6ea8, metalness: 0.35, roughness: 0.38 },
  },
  'warm-terracotta': {
    label: 'Warm Terracotta',
    config: { color: 0xb56a4a, metalness: 0.12, roughness: 0.48 },
  },
}

export const BACKGROUND_PRESETS: Record<
  BackgroundPreset,
  { label: string; color: number; gridColor: number; gridCenter: number }
> = {
  'dark-studio': {
    label: 'Dark Studio',
    color: 0x0c0e12,
    gridColor: 0x2a3140,
    gridCenter: 0x4a5a72,
  },
  'light-studio': {
    label: 'Light Studio',
    color: 0xe8ecf1,
    gridColor: 0xc5ccd6,
    gridCenter: 0x8a96a8,
  },
}

export function createMaterial(preset: MaterialPreset): THREE.MeshStandardMaterial {
  const { config } = MATERIAL_PRESETS[preset]
  return new THREE.MeshStandardMaterial({
    color: config.color,
    metalness: config.metalness,
    roughness: config.roughness,
    side: THREE.DoubleSide,
    flatShading: false,
  })
}

# STL Viewer

A sleek, mobile-friendly Web 3D STL viewer built with React, TypeScript, Vite, and Three.js.

## Features

- Load local ASCII & Binary `.stl` files (file picker + desktop drag-and-drop)
- Auto-center / frame models, compute normals when missing
- Metadata HUD: triangles, vertices, bounds, format, size
- Built-in samples: Gear, Torus Knot (default), Icosahedron
- OrbitControls with touch (rotate / pinch-zoom / pan) and mouse
- Studio lighting, solid / wireframe / solid+wire modes
- Material & background presets, grid toggle, reset camera

## Develop

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

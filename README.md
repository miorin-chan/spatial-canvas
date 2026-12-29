# @miorin/spatial-canvas

The engine under a pannable, zoomable React canvas: camera geometry, gestures,
a dot grid, and edges drawn on one screen-space `<canvas>`.
It has no visual design of its own, so each app brings its cards, chrome, and class names.

See [DESIGN.md](DESIGN.md) for boundaries and invariants, or [README.zh.md](README.zh.md) for Chinese docs.

## Usage

`useSpatialCamera` owns the camera.
Give its refs to three elements, and pass its registry to anything that should keep its size while the canvas zooms.

```tsx
import { useRef } from 'react'
import { cubicEdgeGeometry } from '@miorin/spatial-canvas'
import { EdgesLayer, useSpatialCamera, ZoomRegistryContext, type DrawEdges } from '@miorin/spatial-canvas/react'

const a = { x: 0, y: 0, width: 200, height: 80 }
const b = { x: 320, y: 40, width: 200, height: 80 }
const edges = () => [{ geometry: cubicEdgeGeometry(a, b), state: 'normal' as const }]

export function Canvas() {
  const drawEdges = useRef<DrawEdges | null>(null)
  const spatial = useSpatialCamera({ onFrame: (camera) => drawEdges.current?.(camera) })
  return (
    <div ref={spatial.viewportRef} className="viewport" onPointerDown={spatial.startPan}>
      <div ref={spatial.gridRef} className="grid" style={spatial.gridStyle()} />
      <ZoomRegistryContext.Provider value={spatial.zoomRegistry}>
        <div ref={spatial.worldRef} className="world" style={spatial.worldStyle()}>{/* cards */}</div>
      </ZoomRegistryContext.Provider>
      <EdgesLayer
        className="edges"
        edges={edges}
        viewportWidth={spatial.viewportSize.width}
        viewportHeight={spatial.viewportSize.height}
        cameraRef={spatial.cameraRef}
        drawRef={drawEdges}
      />
    </div>
  )
}
```

The `world` element needs `position: absolute; transform-origin: 0 0`.
A wheel pans, Ctrl or ⌘ with the wheel zooms at the pointer,
and `keepsWheel` lets a scrollable element inside a card keep the event.

## Exports

- `@miorin/spatial-canvas`: `Box`, `Camera`, and pure functions that convert coordinates,
  zoom, fit, focus, and route cubic edges.
  No DOM and no React.
- `@miorin/spatial-canvas/react`: `useSpatialCamera`, `EdgesLayer`, and the counter-scale helpers `ZoomRegistryContext`
  and `useCounterScaleRef`, which set `--canvas-zoom` on registered elements.

## Verify

```sh
npm run check
```

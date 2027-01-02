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

Fingers need some CSS first, because a browser scrolls, zooms, and selects with them by itself.
Set `touch-action: none` on the viewport and on every scroll container inside it,
since each of those gives fingers back to the browser.
Set `user-select: none` with its `-webkit-` twin on the viewport, or a resting finger selects text in Safari,
and set both back to `text` wherever people should be able to select something.

Then call `startPan` for every `pointerdown` of a finger, except where your app has something else to drag.
A finger pans only after it has moved a few pixels, so taps still click and a long press still selects text.
The second argument of `startPan` names an element whose overflow a finger scrolls instead,
if something in it can still move that way when the drag begins.
Two fingers pinch by themselves wherever they land on the viewport,
and your handlers never see the second one come down, so it cannot start another drag.
`onPinchStart` tells you when they begin, and is the place to drop the drag of the first one.

## Exports

- `@miorin/spatial-canvas`: `Box`, `Camera`, and pure functions that convert coordinates,
  zoom, fit, focus, and route cubic edges.
  No DOM and no React.
- `@miorin/spatial-canvas/react`: `useSpatialCamera`, `EdgesLayer`, and the counter-scale helpers `ZoomRegistryContext`
  and `useCounterScaleRef`, which set `--canvas-zoom` on registered elements.
  `PanStart` is the type of the press that `startPan` takes.
  Three more help with drags of your own: `TOUCH_SLOP` is how many pixels a finger may drift before it drags,
  `isOnCanvas` tells the canvas from a dialog that has opened there and covers the page,
  and `isOnSelectionHandle` tells whether a finger has landed on an end of the selected text.
  Safari moves that end by itself but reports the finger as well, so nothing else should start to move with it.

## Verify

```sh
pnpm run check
```

import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'

import { useSpatialCamera, type SpatialCamera } from '../dist/react/index.js'

const createPage = () => Object.assign(new EventTarget(), {
  closest: () => null, setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: () => undefined,
})

test('a drag follows the pointer that started it, and lasts until that pointer is released', () => {
  const page = createPage()
  Object.assign(globalThis, { window: page })
  const pointer = (type: string, pointerId: number, clientX: number, clientY: number) => {
    page.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY }))
  }
  let spatial!: SpatialCamera
  renderToStaticMarkup(createElement(() => {
    spatial = useSpatialCamera()
    return null
  }))
  let settled = 0
  spatial.subscribeSettle(() => { settled += 1 })
  const state = () => [spatial.isPanning(), spatial.cameraRef.current.x, spatial.cameraRef.current.y, settled]

  assert.deepEqual(state(), [false, 0, 0, 0])
  spatial.startPan({ pointerId: 1, clientX: 100, clientY: 100 })
  pointer('pointermove', 1, 130, 90)
  assert.deepEqual(state(), [true, 30, -10, 0])
  pointer('pointermove', 2, 500, 500)
  pointer('pointerup', 2, 500, 500)
  assert.deepEqual(state(), [true, 30, -10, 0], 'another pointer changes nothing')
  pointer('pointerup', 1, 130, 90)
  assert.deepEqual(state(), [false, 30, -10, 1])
  pointer('pointermove', 1, 900, 900)
  assert.deepEqual(state(), [false, 30, -10, 1], 'the pointer is no longer followed')
})

test('the wheel and two fingers zoom the mounted viewport where it is now, tell the app first, and let go of it on unmount', async () => {
  const page = createPage()
  Object.assign(globalThis, {
    window: Object.assign(page, {
      HTMLIFrameElement: class {},
      // Node adds a listener with a plain `true` as capturing, but does not find it again by the same `true`.
      removeEventListener: (type: string, listener: () => void, capture = false) => {
        EventTarget.prototype.removeEventListener.call(page, type, listener, { capture })
      },
    }),
    ResizeObserver: class { observe() {} disconnect() {} },
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const text = Object.assign(new EventTarget(), { nodeType: 9 })
  let left = 0
  const viewport = Object.assign(new EventTarget(), {
    ownerDocument: text, contains: (node: unknown) => node !== null, setPointerCapture: () => undefined, getBoundingClientRect: () => ({ left, top: 0 }),
  })
  const pointer = (type: string, pointerId: number, clientX: number) => {
    page.dispatchEvent(Object.assign(new Event(type), {
      pointerType: 'touch', pointerId, clientX, clientY: 0,
    }))
  }
  let spatial!: SpatialCamera
  const pinches: number[] = []
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument: text }) as unknown as Element)
  await act(() => root.render(createElement(() => {
    spatial = useSpatialCamera({ onPinchStart: () => { pinches.push(spatial.cameraRef.current.zoom) } })
    spatial.viewportRef.current = viewport as unknown as HTMLDivElement
    return null
  })))

  const wheel = (init: object) => {
    viewport.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaMode: 0, clientX: 260, clientY: 0, ...init }))
  }
  // The page scrolls under a pointer that rests on the canvas, which people pan and then zoom.
  left = 60
  wheel({ deltaY: 40 })
  wheel({ ctrlKey: true, deltaY: -90 })
  const { x, zoom } = spatial.cameraRef.current
  assert.ok(zoom > 1 && Math.abs(x - (200 - 200 * zoom)) < 1e-6, 'what is under the pointer stays there')
  spatial.updateCamera({ x: 0, y: 0, zoom: 1 })

  left = 100
  pointer('pointerdown', 1, 200)
  pointer('pointerdown', 2, 300)
  pointer('pointermove', 2, 400)
  assert.deepEqual([spatial.cameraRef.current, pinches], [{ x: -100, y: 0, zoom: 2 }, [1]])

  await act(() => root.unmount())
  pointer('pointerdown', 1, 200)
  pointer('pointerdown', 2, 300)
  assert.deepEqual([spatial.isPanning(), pinches], [false, [1]])
  for (const type of ['mousedown', 'click']) {
    const tap = Object.assign(new Event(type, { cancelable: true }), { detail: 1 })
    assert.equal(page.dispatchEvent(tap), true, 'the pinch does not cost the page its next tap')
  }
})

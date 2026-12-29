import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { useSpatialCamera, type SpatialCamera } from '../dist/react/index.js'

test('a drag follows the pointer that started it, and lasts until that pointer is released', () => {
  const page = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: () => undefined,
  })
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
  assert.deepEqual(state(), [true, 30, -10, 0], 'a second finger changes nothing')
  pointer('pointerup', 1, 130, 90)
  assert.deepEqual(state(), [false, 30, -10, 1])
  pointer('pointermove', 1, 900, 900)
  assert.deepEqual(state(), [false, 30, -10, 1], 'the pointer is no longer followed')
})

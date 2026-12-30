import assert from 'node:assert/strict'
import test from 'node:test'

import {
  boxIntersectsRect, boxVisibleInViewport, clampZoom, cubicEdgeGeometry, cubicEdgePath, fitBoundsCamera, focusNearestCamera,
  focusTopReadableCamera, focusWorldPoint, gridStepForZoom, pinchCamera, screenToWorld, snapToDevicePixel,
  viewportCenterWorldY, visibleWorldRect, wheelZoomFactor, zoomAtPoint, type Point,
} from '../src/core/geometry.ts'

test('zoom stays in range and keeps the world point under the cursor in place', () => {
  assert.equal(clampZoom(0.01), 0.1)
  assert.equal(clampZoom(10), 2.5)
  assert.equal(clampZoom(Number.NaN), 1)

  const rect = { left: 100, top: 50 }
  const camera = { x: 40, y: 20, zoom: 2 }
  const before = screenToWorld(300, 190, rect, camera)
  assert.deepEqual(before, { x: 80, y: 60 })
  const zoomed = zoomAtPoint(camera, 0.5, 300, 190, rect)
  assert.equal(zoomed.zoom, 1)
  assert.deepEqual(screenToWorld(300, 190, rect, zoomed), before)
})

test('what lies under two fingers follows them, and past the zoom limit only their middle does', () => {
  const rect = { left: 100, top: 50 }
  const camera = { x: 40, y: 20, zoom: 1 }
  const [a, b]: readonly [Point, Point] = [{ x: 200, y: 200 }, { x: 300, y: 240 }]

  const [c, d]: readonly [Point, Point] = [{ x: 170, y: 240 }, { x: 370, y: 320 }]
  const spread = pinchCamera(camera, [a, b], [c, d], rect)
  assert.equal(spread.zoom, 2)
  assert.deepEqual(screenToWorld(c.x, c.y, rect, spread), screenToWorld(a.x, a.y, rect, camera))
  assert.deepEqual(screenToWorld(d.x, d.y, rect, spread), screenToWorld(b.x, b.y, rect, camera))

  const widest = pinchCamera(camera, [a, b], [{ x: 0, y: 120 }, { x: 500, y: 320 }], rect)
  assert.equal(widest.zoom, 2.5)
  assert.deepEqual(screenToWorld(250, 220, rect, widest), screenToWorld(250, 220, rect, camera))
})

test('a wheel event zooms in for negative deltas, and a coarse wheel notch is clamped', () => {
  assert.ok(wheelZoomFactor(-10, 0) > 1)
  assert.ok(wheelZoomFactor(10, 0) < 1)
  assert.equal(wheelZoomFactor(400, 0), wheelZoomFactor(40, 0))
  assert.equal(wheelZoomFactor(1, 1), wheelZoomFactor(16, 0))
})

test('fit and focus center content inside the insets', () => {
  const fit = fitBoundsCamera([{ x: 100, y: 100, width: 400, height: 200 }], 1200, 800)
  assert.ok(fit.zoom > 0.25 && fit.zoom <= 1.05)
  assert.deepEqual(fitBoundsCamera([], 1200, 800), { x: 0, y: 0, zoom: 1 })
  assert.deepEqual(focusWorldPoint(300, 200, 1000, 600, 1), { x: 200, y: 100, zoom: 1 })

  const insets = { top: 60, right: 40, bottom: 260, left: 40 }
  const fitWithInsets = fitBoundsCamera([{ x: 0, y: 0, width: 400, height: 200 }], 1000, 800, insets)
  assert.ok(fitWithInsets.y < fit.y + 100)
  // The unobstructed center is x = 40 + 920/2 = 500, y = 60 + 480/2 = 300.
  const focused = focusWorldPoint(200, 100, 1000, 800, 1, insets)
  assert.deepEqual(focused, { x: 300, y: 200, zoom: 1 })
  assert.equal(boxVisibleInViewport({ x: 150, y: 50, width: 100, height: 100 }, 1000, 800, focused, insets), true)
  assert.equal(boxVisibleInViewport({ x: 150, y: 460, width: 100, height: 100 }, 1000, 800, focused, insets), false)
})

test('a tall box is read from its top, or from the nearest position already on screen', () => {
  const insets = { top: 108, right: 48, bottom: 160, left: 48 }
  const tall = { x: 60, y: 60, width: 680, height: 9000 }

  const top = focusTopReadableCamera(tall, 1280, 800, insets, 0.95)
  assert.equal(top.zoom, 0.95)
  assert.equal(top.y, Math.round(108 + 20 - 60 * 0.95))

  const middle = { x: -800, y: Math.round(108 + 532 / 2 - 3200), zoom: 1 }
  const nearMiddle = focusNearestCamera(tall, 1280, 800, middle, insets)
  assert.deepEqual(nearMiddle, { x: Math.round(48 + 1184 / 2 - 400), y: middle.y, zoom: 1 })
  assert.equal(viewportCenterWorldY(nearMiddle, 800, insets), 3200)
  assert.equal(viewportCenterWorldY(nearMiddle, 0, insets), undefined)

  const above = focusNearestCamera(tall, 1280, 800, { x: -800, y: 900, zoom: 1 }, insets)
  assert.equal(above.y, Math.round(108 + 20 - 60))
  const below = focusNearestCamera(tall, 1280, 800, { x: -800, y: -14000, zoom: 1 }, insets)
  assert.equal(below.y, Math.round(800 - 160 - 20 - (60 + 9000)))

  const short = focusNearestCamera({ x: 60, y: 60, width: 680, height: 300 }, 1280, 800, middle, insets)
  assert.deepEqual(short, focusWorldPoint(400, 210, 1280, 800, 1, insets))
})

test('edges leave and enter on the sides that face each other', () => {
  const source = { x: 0, y: 0, width: 100, height: 80 }
  const beside = cubicEdgePath(source, { x: 240, y: 0, width: 100, height: 80 })
  assert.deepEqual([beside.from, beside.to], [{ x: 100, y: 40 }, { x: 240, y: 40 }])
  assert.match(beside.d, /^M 100\.0 40\.0 C /)
  const below = cubicEdgePath(source, { x: 10, y: 260, width: 100, height: 80 })
  assert.deepEqual([below.from, below.to], [{ x: 50, y: 80 }, { x: 60, y: 260 }])

  const { bounds, d } = cubicEdgeGeometry(source, { x: 240, y: 0, width: 100, height: 80 })
  assert.equal(d, beside.d)
  assert.ok(bounds.x <= 100 && bounds.x + bounds.width >= 240)
})

test('boxes that share an edge intersect, and boxes with a gap do not', () => {
  const box = { x: 10, y: 10, width: 50, height: 50 }
  assert.equal(boxIntersectsRect(box, { x: 40, y: 40, width: 30, height: 30 }), true)
  assert.equal(boxIntersectsRect(box, { x: 60, y: 10, width: 5, height: 5 }), true)
  assert.equal(boxIntersectsRect(box, { x: 70, y: 70, width: 30, height: 30 }), false)
})

test('the dot grid keeps a readable step, and positions snap to device pixels', () => {
  assert.equal(gridStepForZoom(1), 24)
  assert.equal(gridStepForZoom(0.1), 19.2)
  assert.equal(gridStepForZoom(2.5), 30)
  assert.equal(gridStepForZoom(Number.NaN), 24)
  assert.equal(gridStepForZoom(-1), 24)

  assert.equal(snapToDevicePixel(10.26, 2), 10.5)
  assert.equal(snapToDevicePixel(10.24, 2), 10)
  assert.equal(snapToDevicePixel(10.6, 1), 11)
  assert.equal(snapToDevicePixel(10.6, 0), 11)
  assert.equal(snapToDevicePixel(Number.NaN, 2), 0)

  assert.deepEqual(visibleWorldRect(800, 600, { x: -100, y: 50, zoom: 2 }), { x: 50, y: -25, width: 400, height: 300 })
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { EdgesLayer } from '../dist/react/index.js'

test('lines take new colors once a transition has shown them, wherever on the page the theme changed', async () => {
  const theme = { color: 'black', borderTopColor: 'blue' }
  const strokes: unknown[] = []
  const pen = Object.assign(Object.fromEntries(['setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'bezierCurveTo', 'closePath', 'fill']
    .map((name) => [name, () => undefined])), { strokeStyle: '', stroke() { strokes.push(this.strokeStyle) } })
  const element = (tagName: string) => Object.assign(new EventTarget(), {
    nodeType: 1, tagName, nodeName: tagName, namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page, style: {} as Record<string, string>,
    setAttribute() {}, appendChild() {}, removeChild() {}, getContext: () => pen,
  })
  const page: EventTarget = Object.assign(new EventTarget(), { nodeType: 9, createElement: (name: string) => (layer = element(name.toUpperCase())) })
  let layer!: ReturnType<typeof element>
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { HTMLIFrameElement: class {} }), getComputedStyle: () => theme, IS_REACT_ACT_ENVIRONMENT: true,
  })
  const at = (x: number) => ({ x, y: 10 })
  const geometry = { d: '', from: at(0), c1: at(30), c2: at(60), to: at(90), bounds: { x: 0, y: 0, width: 90, height: 20 } }
  const edges = [{ id: 'a', state: 'normal', geometry }, { id: 'b', state: 'active', geometry }] as const
  const container = element('DIV')
  const root = createRoot(container as unknown as Element)
  const cameraRef = { current: { x: 0, y: 0, zoom: 1 } }
  const listed = () => edges
  const show = (size: number) => act(() => root.render(createElement(EdgesLayer, { edges: listed, viewportWidth: size, viewportHeight: size, cameraRef })))
  await show(100)
  assert.deepEqual(strokes.slice(-2), ['black', 'blue'])
  assert.match(layer.style['transition']!, /^color \S+, border-color \S+$/, 'without one nobody hears of the new colors')

  Object.assign(theme, { color: 'white', borderTopColor: 'yellow' })
  await act(() => { container.dispatchEvent(Object.defineProperty(new Event('transitionend'), 'target', { value: layer })) })
  assert.deepEqual(strokes.slice(-2), ['white', 'yellow'])

  await show(0)
  Object.assign(theme, { color: 'green', borderTopColor: 'red' })
  await show(100)
  assert.deepEqual(strokes.slice(-2), ['green', 'red'], 'nothing is in transition while the canvas is hidden')
  await act(() => root.unmount())
})

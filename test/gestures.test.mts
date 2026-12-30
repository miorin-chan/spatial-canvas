import assert from 'node:assert/strict'
import test from 'node:test'

import type { Camera } from '../dist/core/index.js'
import { createPointerGestures } from '../dist/react/pointer-gestures.js'

/** A viewport under fingers. */
function touchscreen(start: Camera = { x: 0, y: 0, zoom: 1 }, safari = true) {
  let dialog: object | null = null
  const page = Object.assign(new EventTarget(), { closest: () => dialog })
  Object.assign(globalThis, { window: page, getComputedStyle: (el: { style: object }) => el.style, CSS: { supports: () => safari } })
  const selection = { type: 'None', anchorNode: null as object | null }
  const text = Object.assign(new EventTarget(), { getSelection: () => selection, activeElement: null as object | null })
  const log: string[] = []
  /** What the browser knows to touch the screen. */
  const present = new Set<number>()
  let beside = false
  const viewport = Object.assign(new EventTarget(), {
    ownerDocument: text,
    contains: (node: unknown) => node !== null && !beside,
    setPointerCapture: (id: number) => {
      if (!present.has(id)) throw new Error('NotFoundError')
      log.push(`capture ${id}`)
    },
  })
  let camera = start
  const gestures = createPointerGestures({
    current: () => camera,
    viewportRect: () => ({ left: 0, top: 0 }),
    move: (next) => { camera = next },
    settle: () => log.push('settle'),
    pinchStart: () => log.push('pinch'),
  })
  gestures.watchFingers(viewport as unknown as HTMLElement)
  const send = (type: string, pointerId: number, clientX: number, clientY: number, pointerType = 'touch') => {
    const event = Object.assign(new Event(type), { pointerType, pointerId, clientX, clientY })
    if (type === 'pointerdown') present.add(pointerId)
    if (type === 'pointerup' || type === 'pointercancel') present.delete(pointerId)
    page.dispatchEvent(event)
    return event
  }
  return {
    /** Whether the press reaches the page. */
    down: (id: number, x: number, y: number) => !send('pointerdown', id, x, y).cancelBubble,
    /** The same on something that pans, where the app calls `startPan`, or in a box that scrolls. */
    press: (id: number, x: number, y: number, target: Element | null = null, scrollable = target) => {
      const { pointerType, pointerId, clientX, clientY } = send('pointerdown', id, x, y)
      gestures.startPan({ pointerType, pointerId, clientX, clientY, target }, scrollable)
    },
    /** Pointer 9, which pans at once. */
    pen: (x: number, y: number) => gestures.startPan(send('pointerdown', 9, x, y, 'pen')),
    move: (id: number, x: number, y: number) => { send('pointermove', id, x, y) },
    /** Whether the browser may still select text with the finger that has just moved. */
    selects: () => viewport.dispatchEvent(new Event('touchmove', { cancelable: true })),
    up: (id: number) => { send('pointerup', id, 0, 0) },
    cancel: (id: number) => { send('pointercancel', id, 0, 0) },
    /** The finger leaves, and the browser does not tell. */
    vanish: (id: number) => { present.delete(id) },
    /** From now on everything happens beside the viewport. */
    leave: () => { beside = true },
    /** From now on everything happens in a dialog that something on the canvas has opened. */
    openDialog: () => { dialog = {} },
    /** Whether a tap reaches the page: with `mousedown`, which gives a field the focus, and with `click`. */
    click: (detail = 1) => {
      const [pressed, clicked] = ['mousedown', 'click'].map((type) => {
        const event = Object.assign(new Event(type, { cancelable: true }), { detail })
        page.dispatchEvent(event)
        assert.equal(event.cancelBubble, event.defaultPrevented, 'handlers and default actions go together')
        return !event.cancelBubble
      })
      assert.equal(pressed, clicked)
      return clicked
    },
    select: (type: 'None' | 'Caret' | 'Range', at: readonly object[] = []) => {
      // Where nothing is selected, a browser has no range to give.
      const getRangeAt = type === 'None' ? null : () => ({ getClientRects: () => at })
      Object.assign(selection, { type, anchorNode: type === 'None' ? null : {}, getRangeAt })
      text.dispatchEvent(new Event('selectionchange'))
    },
    focus: (field: object) => { text.activeElement = field },
    camera: () => [camera.x, camera.y, camera.zoom],
    active: gestures.isActive,
    log,
  }
}

test('fingers in a dialog above the page leave the canvas under it alone', () => {
  const screen = touchscreen()
  screen.openDialog()
  assert.deepEqual([screen.down(1, 0, 0), screen.down(2, 100, 0)], [true, true])
  screen.move(2, 200, 0)
  assert.deepEqual([screen.camera(), screen.log], [[0, 0, 1], []])
})

test('a finger pans from where it has moved a few pixels, and a tap changes nothing', () => {
  const screen = touchscreen()
  screen.press(1, 100, 100)
  screen.move(1, 104, 105)
  screen.up(1)
  assert.deepEqual([screen.camera(), screen.active(), screen.log], [[0, 0, 1], false, []])

  screen.press(1, 100, 100)
  screen.move(1, 100, 110)
  assert.deepEqual(screen.camera(), [0, 0, 1], 'no jump by the way that told the pan from a tap')
  screen.move(1, 130, 160)
  assert.deepEqual([screen.camera(), screen.log], [[30, 50, 1], ['capture 1']])
  screen.up(1)
  assert.deepEqual([screen.active(), screen.log], [false, ['capture 1', 'settle']])
})

test('a drag that the browser takes for a tap does not click', () => {
  const screen = touchscreen()
  screen.press(1, 100, 100)
  screen.move(1, 100, 109)
  screen.up(1)
  assert.deepEqual([screen.click(), screen.click(0)], [false, true], 'only a key or a script still clicks')

  screen.press(1, 100, 100)
  screen.move(1, 100, 107)
  screen.up(1)
  assert.equal(screen.click(), true)

  screen.down(1, 100, 100)
  screen.down(2, 200, 100)
  screen.up(2)
  screen.up(1)
  assert.equal(screen.click(), false, 'after a pinch, too')

  screen.press(1, 100, 100)
  screen.move(1, 100, 120)
  screen.pen(300, 300)
  screen.up(9)
  assert.equal(screen.click(), true, 'a pen or a mouse clicks while a finger is still down')
  screen.up(1)

  screen.press(1, 100, 100)
  screen.move(1, 100, 120)
  screen.leave()
  screen.down(2, 500, 100)
  screen.up(1)
  assert.equal(screen.click(), false, 'a finger beside the canvas does not turn the drag into a tap')
})

test('a second finger takes over wherever it lands, and the one that stays pans on', () => {
  const screen = touchscreen()
  // The first finger drags something of the app's own, so nothing calls `startPan` for it.
  assert.equal(screen.down(1, 100, 100), true)
  screen.move(1, 100, 90)
  assert.deepEqual([screen.camera(), screen.active()], [[0, 0, 1], false])
  assert.equal(screen.down(2, 100, 110), false, 'so nothing under it starts a drag')
  assert.deepEqual([screen.active(), screen.log], [true, ['capture 1', 'pinch', 'capture 2']])

  screen.move(2, 100, 130)
  assert.deepEqual(screen.camera(), [-100, -90, 2], 'twice as far apart, and the first finger holds its place')
  screen.up(1)
  assert.deepEqual([screen.camera(), screen.active()], [[-100, -90, 2], true])
  screen.move(2, 107, 130)
  assert.deepEqual(screen.camera(), [-93, -90, 2])
  screen.cancel(2)
  assert.deepEqual([screen.active(), screen.log.at(-1)], [false, 'settle'])

  screen.leave()
  screen.down(1, 100, 100)
  screen.down(2, 200, 100)
  assert.equal(screen.active(), false, 'two fingers beside the canvas are not its own')
})

test('a palm on the screen does not stop the pan of a pen, and a pen does not stop a pinch', () => {
  const screen = touchscreen()
  screen.pen(100, 100)
  screen.move(9, 110, 100)
  screen.press(1, 300, 300)
  screen.move(1, 300, 320)
  screen.move(9, 140, 100)
  screen.vanish(1)
  screen.down(2, 300, 300)
  screen.up(2)
  assert.deepEqual([screen.camera(), screen.active()], [[40, 0, 1], true])
  screen.pen(0, 0)
  screen.move(9, 0, 5)
  assert.deepEqual(screen.camera(), [40, 5, 1], 'the next press starts over, even if nobody saw the pen leave')
  screen.up(9)

  screen.down(1, 0, 0)
  screen.down(2, 100, 0)
  screen.pen(300, 300)
  screen.move(2, 200, 0)
  assert.deepEqual(screen.camera(), [80, 10, 2])
})

test('a long press that selects text or takes the caret holds the canvas, and an older selection does not', () => {
  const screen = touchscreen()
  for (const type of ['Range', 'Caret'] as const) {
    screen.press(1, 100, 100)
    screen.select(type)
    screen.move(1, 160, 100)
    assert.deepEqual([screen.camera(), screen.active()], [[0, 0, 1], false])
    screen.up(1)
  }

  // The caret of the last press is still there.
  screen.press(1, 100, 100)
  screen.move(1, 100, 110)
  screen.select('Range')
  screen.move(1, 100, 150)
  screen.up(1)
  screen.press(1, 100, 100)
  screen.select('None')
  screen.move(1, 110, 100)
  screen.move(1, 120, 100)
  screen.up(1)
  assert.deepEqual(screen.camera(), [10, 40, 1])

  screen.press(1, 100, 100)
  screen.leave()
  screen.select('Caret')
  screen.move(1, 110, 100)
  screen.move(1, 120, 100)
  assert.deepEqual(screen.camera(), [20, 40, 1], 'a caret that moves in a field beside the canvas is not its work')
})

test('a finger that drags the canvas selects no text when it leaves, and one that rests may', () => {
  const screen = touchscreen()
  screen.press(1, 100, 100)
  screen.move(1, 100, 105)
  assert.equal(screen.selects(), true)
  screen.move(1, 100, 110)
  assert.equal(screen.selects(), false)
  screen.up(1)

  screen.press(1, 100, 100)
  screen.select('Range')
  screen.move(1, 100, 150)
  assert.equal(screen.selects(), true, 'the selection grows with the finger')
  screen.down(2, 200, 100)
  assert.equal(screen.selects(), false, 'until it pinches')
})

test('a finger that lands on an end of the selection leaves it to the browser', () => {
  const pansFrom = (x: number, y: number, zoom: number, { type = 'Range' as 'Range' | 'Caret', safari = true } = {}) => {
    const screen = touchscreen({ x: 0, y: 0, zoom }, safari)
    screen.select(type, [
      { left: 200, right: 500, top: 100, bottom: 120 }, { left: 0, right: 500, top: 120, bottom: 340 }, { left: 0, right: 300, top: 340, bottom: 360 },
    ])
    screen.focus({ selectionStart: 2, selectionEnd: 5, getBoundingClientRect: () => ({ left: 900, right: 990, top: 0, bottom: 400 }) })
    screen.press(1, x, y)
    screen.move(1, x, y + 10)
    screen.move(1, x, y + 30)
    return screen.camera()[1] === 20
  }
  // Safari puts the first handle above the text and the last one below it.
  assert.deepEqual([pansFrom(180, 60, 1), pansFrom(320, 400, 1)], [false, false])
  assert.deepEqual([pansFrom(180, 50, 1), pansFrom(160, 60, 1), pansFrom(320, 410, 1)], [true, true, true])
  assert.deepEqual([pansFrom(250, 130, 1), pansFrom(0, 230, 1)], [true, true], 'the text between them has no handles')
  assert.deepEqual([pansFrom(160, 20, 2), pansFrom(180, 60, 0.5)], [false, true], 'the handles are as large as the canvas makes them')
  assert.equal(pansFrom(180, 60, 1, { type: 'Caret' }), true)
  assert.equal(pansFrom(180, 60, 1, { safari: false }), true, 'other browsers keep such a finger to themselves')
  const screen = touchscreen()
  screen.select('Range', [{ left: 200, right: 500, top: 100, bottom: 120 }])
  screen.pen(180, 60)
  screen.move(9, 180, 80)
  assert.deepEqual(screen.camera(), [0, 20, 1], 'only a finger takes handles')

  const field = { selectionStart: 2, selectionEnd: 5, getBoundingClientRect: () => ({ left: 200, right: 500, top: 100, bottom: 400 }) }
  const pansAt = (x: number, y: number) => {
    const screen = touchscreen()
    screen.focus(field)
    screen.press(1, x, y)
    screen.move(1, x, y + 10)
    screen.move(1, x, y + 30)
    return screen.camera()[1] === 20
  }
  assert.deepEqual([pansAt(350, 250), pansAt(170, 60), pansAt(530, 440)], [false, false, false], 'nothing tells where a field shows its selection')
  assert.deepEqual([pansAt(350, 50), pansAt(540, 250)], [true, true])
  field.selectionEnd = 2
  assert.equal(pansAt(350, 250), true)
})

test('a finger scrolls a box that can still move its way, and pans otherwise', () => {
  const screen = touchscreen({ x: 0, y: 0, zoom: 2 })
  const box = {
    scrollLeft: 0, scrollTop: 0, scrollWidth: 100, clientWidth: 100, scrollHeight: 300, clientHeight: 100, parentElement: null,
    style: { overflowX: 'auto', overflowY: 'auto', direction: 'ltr' },
    contains: (el: unknown) => el === box,
    // The last position is a fraction short of what the lengths promise, as on a real screen.
    scrollTo: ({ top }: { top: number }) => { box.scrollTop = Math.max(0, Math.min(199.5, top)) },
  }
  const swipe = (dx: number, dy: number) => {
    screen.press(1, 100, 100, box as unknown as Element)
    screen.move(1, 100 + 10 * Math.sign(dx), 100 + 10 * Math.sign(dy))
    screen.move(1, 100 + 10 * Math.sign(dx) + dx, 100 + 10 * Math.sign(dy) + dy)
    screen.up(1)
    return [box.scrollTop, ...screen.camera()]
  }
  assert.deepEqual(swipe(0, -60), [30, 0, 0, 2], 'the text follows the finger at any zoom')
  assert.equal(screen.click(), false)
  assert.deepEqual(swipe(-60, 0), [30, -60, 0, 2], 'nothing to scroll sideways')
  assert.deepEqual(swipe(0, -900), [199.5, -60, 0, 2])
  assert.deepEqual(swipe(0, -50), [199.5, -60, -50, 2], 'the box is at its end')
  assert.deepEqual(swipe(0, 40), [179.5, -60, -50, 2])
})

test('a finger scrolls the innermost box that scrolls its way, up to the one that it may scroll', () => {
  const screen = touchscreen()
  const boxIn = (parentElement: object | null, overflowX: string, overflowY: string) => {
    const box = {
      scrollLeft: 50, scrollTop: 50, scrollWidth: 200, clientWidth: 100, scrollHeight: 200, clientHeight: 100, parentElement,
      style: { overflowX, overflowY, direction: 'ltr' },
      contains: (el: { parentElement: object | null } | null): boolean => el !== null && (el === box || box.contains(el.parentElement as typeof el)),
      scrollTo: ({ left, top }: { left: number; top: number }) => { Object.assign(box, { scrollLeft: left, scrollTop: top }) },
    }
    return box
  }
  const page = boxIn(null, 'auto', 'auto')
  const card = boxIn(page, 'hidden', 'auto')
  const table = boxIn(card, 'auto', 'hidden')
  const cell = boxIn(table, 'visible', 'visible')
  const swipe = (dx: number, dy: number, scrollable: object | null) => {
    screen.press(1, 100, 100, cell as unknown as Element, scrollable as Element | null)
    screen.move(1, 100 + dx, 100 + dy)
    screen.move(1, 100 + 2 * dx, 100 + 2 * dy)
    screen.up(1)
    return [table, card].map(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop])
  }
  assert.deepEqual(swipe(-20, 0, card), [[70, 50], [50, 50]])
  assert.deepEqual(swipe(0, -20, card), [[70, 50], [50, 70]])
  assert.deepEqual(screen.camera(), [0, 0, 1])
  assert.deepEqual(swipe(0, -20, null), [[70, 50], [50, 70]])
  assert.deepEqual(screen.camera(), [0, -20, 1])

  card.scrollTop = 100
  assert.deepEqual([swipe(0, -20, card), page.scrollTop, screen.camera()], [[[70, 50], [50, 100]], 50, [0, -40, 1]], 'what is around that one stays')

  for (const { style } of [table, card]) style.direction = 'rtl'
  table.scrollLeft = 0
  assert.deepEqual(swipe(20, 0, card), [[-20, 50], [50, 100]], 'text from right to left starts at the right end')
  card.scrollTop = 50
  assert.deepEqual(swipe(0, -20, card), [[-20, 50], [50, 70]], 'and at the top')
})

test('a finger whose end was never reported does not pinch with the next one', () => {
  const screen = touchscreen()
  screen.press(1, 100, 100)
  screen.down(2, 300, 300)
  screen.vanish(1)
  screen.vanish(2)

  screen.press(3, 50, 50)
  assert.equal(screen.click(), true, 'and it can tap')
  screen.move(3, 50, 60)
  screen.move(3, 50, 80)
  screen.up(3)
  assert.deepEqual([screen.camera(), screen.active()], [[0, 20, 1], false])
})

import { pinchCamera, type Camera, type Point } from '../core/geometry.js'

/** How far a finger may drift, in pixels, before it drags something. A tap or a long press is never quite still. */
export const TOUCH_SLOP = 8

/** How far from an end of a selection Safari still takes a finger for a handle, measured on iOS 26. It grows with the zoom. */
const HANDLE_REACH = { x: 32, y: 44 }

/** The press that starts a pan; any pointer event fits. */
export interface PanStart {
  readonly clientX: number
  readonly clientY: number
  readonly pointerId: number
  /** A finger (`touch`) pans only after it has moved a few pixels. Every other pointer pans at once. */
  readonly pointerType?: string
  readonly target?: EventTarget | null
}

interface Contact extends Point {
  readonly id: number
}

/** `from` tells where the pointers were while the camera was at `origin`. */
type Gesture =
  /** A finger that has hardly moved, so it may still be a tap or a long press. */
  | { readonly kind: 'press'; readonly from: Contact; readonly target: Element | null; readonly scrollable: Element | null }
  | { readonly kind: 'pan'; readonly from: Contact; readonly origin: Camera }
  | { readonly kind: 'scroll'; readonly from: Contact; readonly box: Element; readonly left: number; readonly top: number }
  | { readonly kind: 'pinch'; readonly from: readonly [Contact, Contact]; readonly origin: Camera }

/** What the gestures move. */
export interface GestureCamera {
  readonly current: () => Camera
  readonly viewportRect: () => { readonly left: number; readonly top: number } | null
  readonly move: (next: Camera) => void
  /** The last pointer that moved the camera has left. */
  readonly settle: () => void
  /** A second finger came down, and the camera starts to follow both. */
  readonly pinchStart: () => void
}

export interface PointerGestures {
  /** A finger scrolls what overflows inside `scrollable` instead, in the directions in which that is possible. */
  readonly startPan: (event: PanStart, scrollable?: Element | null) => void
  readonly isActive: () => boolean
  /** Lets two fingers zoom anywhere on the viewport, until the result is called. */
  readonly watchFingers: (viewport: HTMLElement) => () => void
}

function contactOf(event: PanStart): Contact {
  return { id: event.pointerId, x: event.clientX, y: event.clientY }
}

/** The innermost box from `target` up to `root` that can still scroll the way the finger goes. */
function scrollBoxAt(target: Element | null, root: Element | null, dx: number, dy: number): Element | null {
  const sideways = Math.abs(dx) > Math.abs(dy)
  const forward = (sideways ? dx : dy) < 0
  for (let el = target; el && root?.contains(el); el = el.parentElement) {
    const { overflowX, overflowY, direction } = getComputedStyle(el)
    const [overflow, at, length] = sideways
      ? [overflowX, el.scrollLeft, el.scrollWidth - el.clientWidth]
      : [overflowY, el.scrollTop, el.scrollHeight - el.clientHeight]
    const start = sideways && direction === 'rtl' ? -length : 0
    // Positions are fractional while lengths are not, so a box may rest up to a pixel before its end.
    if (/auto|scroll/.test(overflow) && (forward ? at < start + length - 1 : at > start + 1)) return el
  }
  return null
}

/**
 * Whether a finger may take hold of an end of the selection. Safari moves that end by itself, and reports the finger as well,
 * so nothing else should move with it.
 */
export function isOnSelectionHandle({ clientX, clientY }: PanStart, page: Document, zoom: number): boolean {
  // Only Safari on a touch screen knows this property. Other browsers keep such a finger to themselves.
  if (!CSS.supports('-webkit-touch-callout', 'none')) return false
  const [x, y] = [HANDLE_REACH.x * zoom, HANDLE_REACH.y * zoom]
  const isLevel = ({ top, bottom }: DOMRect) => clientY >= top - y && clientY <= bottom + y
  // Where a text field shows its selection is unknown, so all of it counts, together with the handles that stick out.
  const field = page.activeElement as (Element & Partial<HTMLTextAreaElement>) | null
  if (field && field.selectionStart !== field.selectionEnd) {
    const box = field.getBoundingClientRect()
    if (isLevel(box) && clientX >= box.left - x && clientX <= box.right + x) return true
  }
  const selection = page.getSelection()
  const lines = selection?.type === 'Range' ? [...selection.getRangeAt(0).getClientRects()] : []
  return [...lines.slice(0, 1), ...lines.slice(-1)].some((line) => (
    isLevel(line) && Math.min(Math.abs(clientX - line.left), Math.abs(clientX - line.right)) <= x
  ))
}

/** Whether something is on the canvas, and not in a dialog that has opened from there and covers the page. */
export function isOnCanvas(viewport: Element, target: Element): boolean {
  return viewport.contains(target) && !viewport.contains(target.closest('dialog'))
}

/** Follows the pointers that drag the canvas, and the fingers that pinch it. */
export function createPointerGestures(camera: GestureCamera): PointerGestures {
  let gesture: Gesture | null = null
  /** Every finger on the viewport, in the order in which they came down. A pinch follows the first two. */
  let fingers: readonly Contact[] = []
  /** Whether the latest fingers have moved something, so that they were no tap. */
  let dragged = false
  let watched: HTMLElement | null = null

  /** Starts anew from where the fingers are, so that the camera never jumps when one comes or goes. */
  const followFingers = (): Gesture | null => {
    const [first, second] = fingers
    if (!first) return null
    const origin = camera.current()
    return second ? { kind: 'pinch', from: [first, second], origin } : { kind: 'pan', from: first, origin }
  }

  const onMove = (event: PointerEvent) => {
    const to = contactOf(event)
    fingers = fingers.map((finger) => (finger.id === to.id ? to : finger))
    if (gesture?.kind === 'pinch') {
      const [first, second] = fingers
      const rect = camera.viewportRect()
      if (first && second && rect) camera.move(pinchCamera(gesture.origin, gesture.from, [first, second], rect))
      return
    }
    if (gesture?.from.id !== to.id) return
    const [dx, dy] = [to.x - gesture.from.x, to.y - gesture.from.y]
    if (gesture.kind === 'pan') {
      camera.move({ ...camera.current(), x: gesture.origin.x + dx, y: gesture.origin.y + dy })
    } else if (gesture.kind === 'scroll') {
      const { zoom } = camera.current()
      gesture.box.scrollTo({ left: gesture.left - dx / zoom, top: gesture.top - dy / zoom, behavior: 'instant' })
    } else if (Math.hypot(dx, dy) >= TOUCH_SLOP) {
      const box = scrollBoxAt(gesture.target, gesture.scrollable, dx, dy)
      gesture = box
        ? { kind: 'scroll', from: to, box, left: box.scrollLeft, top: box.scrollTop }
        : { kind: 'pan', from: to, origin: camera.current() }
      dragged = true
      // The element under the finger may unmount while it leaves the view.
      take(to.id)
    }
  }

  const onEnd = ({ pointerId }: Pick<PointerEvent, 'pointerId'>) => {
    fingers = fingers.filter(({ id }) => id !== pointerId)
    if (gesture?.kind === 'pinch') {
      gesture = followFingers()
    } else if (gesture?.from.id === pointerId) {
      const panned = gesture.kind === 'pan'
      gesture = null
      if (panned) camera.settle()
    }
    if (gesture === null && fingers.length === 0) stop()
  }

  /** The viewport can only take a finger that is still there. This also ends what the element under it does with a captured pointer. */
  const take = (id: number) => {
    try {
      watched?.setPointerCapture(id)
    } catch {
      onEnd({ pointerId: id })
    }
  }

  const listen = () => {
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  const stop = () => {
    gesture = null
    fingers = []
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
  }

  const startPan = (event: PanStart, scrollable: Element | null = null) => {
    const touch = event.pointerType === 'touch'
    // A palm does not take over from the pen beside it.
    if (gesture?.kind === 'pinch' || (gesture?.kind === 'pan' && touch)) return
    if (touch && watched && isOnSelectionHandle(event, watched.ownerDocument, camera.current().zoom)) return
    const from = contactOf(event)
    gesture = touch
      ? { kind: 'press', from, target: (event.target ?? null) as Element | null, scrollable }
      : { kind: 'pan', from, origin: camera.current() }
    listen()
  }

  const watchFingers = (viewport: HTMLElement) => {
    const page = viewport.ownerDocument
    const onDown = (event: PointerEvent) => {
      const touch = event.pointerType === 'touch'
      // Some fingers leave without a word, such as those that Safari lets scroll a text field.
      if (touch) fingers.forEach(({ id }) => take(id))
      if (!touch || fingers.length === 0) dragged = false
      if (!touch || !isOnCanvas(viewport, event.target as Element)) return
      fingers = [...fingers, contactOf(event)]
      listen()
      if (fingers.length < 2) return
      // The canvas owns this finger, so nothing under it may start a drag with it.
      event.stopPropagation()
      if (gesture?.kind !== 'pinch') camera.pinchStart()
      gesture = followFingers()
      dragged = true
      take(event.pointerId)
    }
    const onSelect = () => {
      // A long press has selected text or taken hold of the caret, and the finger goes on with that.
      // What changes in a field beside the canvas is not its work.
      if (gesture?.kind === 'press' && viewport.contains(page.getSelection()?.anchorNode ?? null)) gesture = null
    }
    const onTouchMove = (event: TouchEvent) => {
      // When a finger trembles as it lands, Safari selects text only once the finger leaves, even after a pan. This calls it off.
      if (dragged) event.preventDefault()
    }
    const onTap = (event: MouseEvent) => {
      // Browsers still take a drag of up to 15 pixels for a tap. A click of the keyboard or a script has no `detail`.
      if (!dragged || event.detail === 0) return
      event.preventDefault()
      event.stopPropagation()
    }
    watched = viewport
    // Before every handler of the page.
    window.addEventListener('pointerdown', onDown, true)
    // This is what gives a text field the focus.
    window.addEventListener('mousedown', onTap, true)
    window.addEventListener('click', onTap, true)
    page.addEventListener('selectionchange', onSelect)
    // On the window, a listener that may refuse would make every scroll beside the canvas wait for it.
    viewport.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      watched = null
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('mousedown', onTap, true)
      window.removeEventListener('click', onTap, true)
      page.removeEventListener('selectionchange', onSelect)
      viewport.removeEventListener('touchmove', onTouchMove)
      stop()
    }
  }

  return { startPan, isActive: () => gesture !== null, watchFingers }
}

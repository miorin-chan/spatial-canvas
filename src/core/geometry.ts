/** Camera, viewport, and edge geometry of a pannable, zoomable canvas. Pure functions over plain data. */

export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Camera {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export interface Point {
  readonly x: number
  readonly y: number
}

export interface ViewportInsets {
  readonly top?: number
  readonly right?: number
  readonly bottom?: number
  readonly left?: number
}

function resolveInsets(padding: number | ViewportInsets): Required<ViewportInsets> {
  if (typeof padding === 'number') {
    return { top: padding, right: padding, bottom: padding, left: padding }
  }
  return {
    top: padding.top ?? 64,
    right: padding.right ?? 64,
    bottom: padding.bottom ?? 64,
    left: padding.left ?? 64,
  }
}

export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 2.5

export function snapToDevicePixel(value: number, devicePixelRatio = 1): number {
  if (!Number.isFinite(value)) return 0
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  return Math.round(value * dpr) / dpr
}

export function gridStepForZoom(zoom: number): number {
  let step = 24 * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1)
  while (step < 16) step *= 2
  while (step > 48) step /= 2
  return Math.round(step * 10) / 10
}

export function visibleWorldRect(
  viewportWidth: number,
  viewportHeight: number,
  camera: Camera,
  padScreen = 0,
): Box {
  const min = screenToWorld(-padScreen, -padScreen, { left: 0, top: 0 }, camera)
  const max = screenToWorld(viewportWidth + padScreen, viewportHeight + padScreen, { left: 0, top: 0 }, camera)
  return {
    x: min.x,
    y: min.y,
    width: Math.max(1, max.x - min.x),
    height: Math.max(1, max.y - min.y),
  }
}

export function focusTopReadableCamera(
  box: Box,
  viewportWidth: number,
  viewportHeight: number,
  insets?: ViewportInsets,
  preferredZoom = 1,
): Camera {
  if (viewportWidth <= 0 || viewportHeight <= 0) return { x: 0, y: 0, zoom: 1 }
  const left = insets?.left ?? 0
  const right = insets?.right ?? 0
  const top = insets?.top ?? 0
  const bottom = insets?.bottom ?? 0
  const availW = Math.max(80, viewportWidth - left - right)
  const availH = Math.max(80, viewportHeight - top - bottom)
  const zoom = clampZoom(Math.min(preferredZoom, availW / Math.max(1, box.width + 64)))
  if (box.height * zoom <= availH) {
    return focusWorldPoint(box.x + box.width / 2, box.y + box.height / 2, viewportWidth, viewportHeight, zoom, insets)
  }
  const screenCenterX = left + availW / 2
  return {
    x: Math.round(screenCenterX - (box.x + box.width / 2) * zoom),
    y: Math.round(top + 20 - box.y * zoom),
    zoom,
  }
}

/**
 * Pan onto a box while preserving the nearest vertical reading position within its bounds.
 */
export function focusNearestCamera(
  box: Box,
  viewportWidth: number,
  viewportHeight: number,
  currentCamera: Camera,
  insets?: ViewportInsets,
  preferredWorldY?: number,
): Camera {
  if (viewportWidth <= 0 || viewportHeight <= 0) return { x: 0, y: 0, zoom: 1 }
  const left = insets?.left ?? 0
  const right = insets?.right ?? 0
  const top = insets?.top ?? 0
  const bottom = insets?.bottom ?? 0
  const availW = Math.max(80, viewportWidth - left - right)
  const availH = Math.max(80, viewportHeight - top - bottom)
  const fitWidthZoom = availW / Math.max(1, box.width + 64)
  const readableZoom = clampZoom(Math.min(1, fitWidthZoom))
  const currentZoom = currentCamera.zoom > 0 ? currentCamera.zoom : 1
  const zoom = box.height * readableZoom <= availH
    ? readableZoom
    : clampZoom(Math.min(Math.max(currentZoom, readableZoom), Math.max(readableZoom, fitWidthZoom)))
  const centerX = box.x + box.width / 2
  if (box.height * zoom <= availH) {
    return focusWorldPoint(centerX, box.y + box.height / 2, viewportWidth, viewportHeight, zoom, insets)
  }
  const currentCenterWorldY = (top + availH / 2 - currentCamera.y) / currentZoom
  const desiredWorldY = preferredWorldY ?? currentCenterWorldY
  const padY = Math.min(20, availH / 4)
  const topWorld = box.y + (availH / 2 - padY) / zoom
  const bottomWorld = box.y + box.height - (availH / 2 - padY) / zoom
  const minWorldY = Math.min(topWorld, bottomWorld)
  const maxWorldY = Math.max(topWorld, bottomWorld)
  const targetWorldY = Math.max(minWorldY, Math.min(maxWorldY, desiredWorldY))
  return focusWorldPoint(centerX, targetWorldY, viewportWidth, viewportHeight, zoom, insets)
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom))
}

export function screenToWorld(
  clientX: number,
  clientY: number,
  rect: { readonly left: number; readonly top: number },
  camera: Camera,
): Point {
  return {
    x: (clientX - rect.left - camera.x) / camera.zoom,
    y: (clientY - rect.top - camera.y) / camera.zoom,
  }
}

export function zoomAtPoint(
  camera: Camera,
  factor: number,
  clientX: number,
  clientY: number,
  rect: { readonly left: number; readonly top: number },
): Camera {
  const nextZoom = clampZoom(camera.zoom * factor)
  const localX = clientX - rect.left
  const localY = clientY - rect.top
  const worldX = (localX - camera.x) / camera.zoom
  const worldY = (localY - camera.y) / camera.zoom
  return {
    x: localX - worldX * nextZoom,
    y: localY - worldY * nextZoom,
    zoom: nextZoom,
  }
}

/** Zooms and pans so that what lay under two fingers follows them. The canvas does not turn with them. */
export function pinchCamera(
  camera: Camera,
  from: readonly [Point, Point],
  to: readonly [Point, Point],
  rect: { readonly left: number; readonly top: number },
): Camera {
  const reach = ([a, b]: readonly [Point, Point]) => Math.hypot(b.x - a.x, b.y - a.y)
  const middle = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const [start, end] = [middle(from), middle(to)]
  const zoomed = zoomAtPoint(camera, reach(to) / Math.max(1, reach(from)), start.x, start.y, rect)
  return { ...zoomed, x: zoomed.x + end.x - start.x, y: zoomed.y + end.y - start.y }
}

export function fitBoundsCamera(
  boxes: readonly Box[],
  viewportWidth: number,
  viewportHeight: number,
  padding: number | ViewportInsets = 64,
): Camera {
  if (boxes.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { x: 0, y: 0, zoom: 1 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const box of boxes) {
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.width)
    maxY = Math.max(maxY, box.y + box.height)
  }
  const insets = resolveInsets(padding)
  const contentW = Math.max(1, maxX - minX)
  const contentH = Math.max(1, maxY - minY)
  const availW = Math.max(80, viewportWidth - insets.left - insets.right)
  const availH = Math.max(80, viewportHeight - insets.top - insets.bottom)
  const zoom = Math.min(1.05, clampZoom(Math.min(availW / contentW, availH / contentH)))
  const centerX = minX + contentW / 2
  const centerY = minY + contentH / 2
  const screenCenterX = insets.left + availW / 2
  const screenCenterY = insets.top + availH / 2
  return {
    x: Math.round(screenCenterX - centerX * zoom),
    y: Math.round(screenCenterY - centerY * zoom),
    zoom,
  }
}

export function focusWorldPoint(
  worldX: number,
  worldY: number,
  viewportWidth: number,
  viewportHeight: number,
  zoom: number,
  insets?: ViewportInsets,
): Camera {
  const nextZoom = clampZoom(zoom)
  const left = insets?.left ?? 0
  const right = insets?.right ?? 0
  const top = insets?.top ?? 0
  const bottom = insets?.bottom ?? 0
  const screenCenterX = insets ? left + Math.max(80, viewportWidth - left - right) / 2 : viewportWidth / 2
  const screenCenterY = insets ? top + Math.max(80, viewportHeight - top - bottom) / 2 : viewportHeight / 2
  return {
    x: Math.round(screenCenterX - worldX * nextZoom),
    y: Math.round(screenCenterY - worldY * nextZoom),
    zoom: nextZoom,
  }
}

export function boxVisibleInViewport(
  box: Box,
  viewportWidth: number,
  viewportHeight: number,
  camera: Camera,
  insets?: ViewportInsets,
): boolean {
  if (viewportWidth <= 0 || viewportHeight <= 0) return true
  const left = insets?.left ?? 0
  const right = insets?.right ?? 0
  const top = insets?.top ?? 0
  const bottom = insets?.bottom ?? 0
  const visibleLeft = Math.min(viewportWidth, Math.max(0, left))
  const visibleTop = Math.min(viewportHeight, Math.max(0, top))
  const visibleRight = Math.max(visibleLeft + 1, viewportWidth - right)
  const visibleBottom = Math.max(visibleTop + 1, viewportHeight - bottom)
  const worldMin = screenToWorld(visibleLeft, visibleTop, { left: 0, top: 0 }, camera)
  const worldMax = screenToWorld(visibleRight, visibleBottom, { left: 0, top: 0 }, camera)
  return boxIntersectsRect(box, {
    x: worldMin.x,
    y: worldMin.y,
    width: Math.max(1, worldMax.x - worldMin.x),
    height: Math.max(1, worldMax.y - worldMin.y),
  })
}

export interface CubicEdgeGeometry {
  readonly from: Point
  readonly c1: Point
  readonly c2: Point
  readonly to: Point
  readonly bounds: Box
  readonly d: string
}

export type CanvasEdgeState = 'normal' | 'active' | 'dimmed'

export interface CanvasEdge {
  readonly geometry: CubicEdgeGeometry
  readonly state: CanvasEdgeState
  /** `arrow` shows direction; `thread` is a plain hairline for dense bundles. Defaults to `arrow`. */
  readonly shape?: 'arrow' | 'thread'
}

export function cubicEdgeGeometry(source: Box, target: Box): CubicEdgeGeometry {
  const sx = source.x + source.width / 2
  const sy = source.y + source.height / 2
  const tx = target.x + target.width / 2
  const ty = target.y + target.height / 2
  const dx = tx - sx
  const dy = ty - sy

  let from: Point
  let to: Point
  let c1: Point
  let c2: Point

  if (Math.abs(dx) >= Math.abs(dy) * 0.65) {
    if (dx >= 0) {
      from = { x: source.x + source.width, y: sy }
      to = { x: target.x, y: ty }
      const offset = Math.max(48, Math.abs(to.x - from.x) * 0.45)
      c1 = { x: from.x + offset, y: from.y }
      c2 = { x: to.x - offset, y: to.y }
    } else {
      from = { x: source.x, y: sy }
      to = { x: target.x + target.width, y: ty }
      const offset = Math.max(48, Math.abs(to.x - from.x) * 0.45)
      c1 = { x: from.x - offset, y: from.y }
      c2 = { x: to.x + offset, y: to.y }
    }
  } else if (dy >= 0) {
    from = { x: sx, y: source.y + source.height }
    to = { x: tx, y: target.y }
    const offset = Math.max(44, Math.abs(to.y - from.y) * 0.45)
    c1 = { x: from.x, y: from.y + offset }
    c2 = { x: to.x, y: to.y - offset }
  } else {
    from = { x: sx, y: source.y }
    to = { x: tx, y: target.y + target.height }
    const offset = Math.max(44, Math.abs(to.y - from.y) * 0.45)
    c1 = { x: from.x, y: from.y - offset }
    c2 = { x: to.x, y: to.y + offset }
  }

  const minX = Math.min(from.x, c1.x, c2.x, to.x) - 12
  const minY = Math.min(from.y, c1.y, c2.y, to.y) - 12
  const maxX = Math.max(from.x, c1.x, c2.x, to.x) + 12
  const maxY = Math.max(from.y, c1.y, c2.y, to.y) + 12
  const bounds: Box = {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
  const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`
  return { from, c1, c2, to, bounds, d }
}

export function cubicEdgePath(
  source: Box,
  target: Box,
): { readonly d: string; readonly from: Point; readonly to: Point } {
  const { d, from, to } = cubicEdgeGeometry(source, target)
  return { d, from, to }
}

export function boxIntersectsRect(
  box: Box,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return (
    box.x <= rect.x + rect.width &&
    box.x + box.width >= rect.x &&
    box.y <= rect.y + rect.height &&
    box.y + box.height >= rect.y
  )
}

/** Zoom factor of one wheel event; the clamp keeps a coarse mouse wheel close to a trackpad pinch. */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaY
  return Math.exp(-Math.max(-40, Math.min(40, pixels)) * 0.006)
}

/** World height at the middle of the unobstructed viewport, or undefined before the viewport has a size. */
export function viewportCenterWorldY(
  camera: Camera,
  viewportHeight: number,
  insets: ViewportInsets,
): number | undefined {
  if (viewportHeight <= 0 || camera.zoom <= 0) return undefined
  const availH = Math.max(80, viewportHeight - (insets.top ?? 0) - (insets.bottom ?? 0))
  return ((insets.top ?? 0) + availH / 2 - camera.y) / camera.zoom
}

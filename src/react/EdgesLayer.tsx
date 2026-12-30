import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { boxIntersectsRect, visibleWorldRect, type Box, type Camera, type CanvasEdge } from '../core/geometry.js'

/** Boxes that a running gesture has moved on screen but not yet committed, by box id. */
export type BoxOverrides = ReadonlyMap<string, Box>

/** Redraws the layer now, for a live camera or live box positions that React does not know about. */
export type DrawEdges = (camera?: Camera, overrides?: BoxOverrides) => void

export interface EdgesLayerProps {
  /**
   * Lists the edges, later ones on top. Pass a function that stays the same while its inputs do: the layer
   * keeps the result for `null` and calls again only for the overrides of a running gesture.
   */
  readonly edges: (overrides: BoxOverrides | null) => readonly CanvasEdge[]
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly cameraRef: RefObject<Camera>
  readonly drawRef?: RefObject<DrawEdges | null>
  /** The element's `color` paints ordinary edges, and its `border-color` paints active ones, also after either changes. */
  readonly className?: string
}

interface EdgeColors {
  readonly normal: string
  readonly active: string
}

const DEFAULT_EDGE_COLORS: EdgeColors = { normal: '#8c929c', active: '#4d6bfe' }

function drawEdge(ctx: CanvasRenderingContext2D, edge: CanvasEdge, camera: Camera, colors: EdgeColors): void {
  const onScreen = (point: { readonly x: number; readonly y: number }) => ({
    x: point.x * camera.zoom + camera.x,
    y: point.y * camera.zoom + camera.y,
  })
  const from = onScreen(edge.geometry.from)
  const c1 = onScreen(edge.geometry.c1)
  const c2 = onScreen(edge.geometry.c2)
  const to = onScreen(edge.geometry.to)

  const isActive = edge.state === 'active'
  const base = Math.max(1.2, Math.min(2.4, 1.5 * Math.max(0.75, Math.min(1.2, camera.zoom))))
  const color = isActive ? colors.active : colors.normal
  ctx.globalAlpha = isActive ? 1 : edge.state === 'dimmed' ? 0.12 : 0.42
  ctx.strokeStyle = color
  ctx.fillStyle = color

  if (edge.shape === 'thread') {
    ctx.lineWidth = base * 0.8
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y)
    ctx.stroke()
    return
  }

  ctx.lineWidth = isActive ? base * 1.35 : base
  const tx = to.x - c2.x
  const ty = to.y - c2.y
  const tangent = Math.hypot(tx, ty) || Math.hypot(to.x - from.x, to.y - from.y) || 1
  const ux = tx / tangent
  const uy = ty / tangent
  const arrowLen = Math.max(6.5, ctx.lineWidth * 4.6)
  const arrowHalfW = arrowLen * 0.44

  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x - ux * (arrowLen * 0.55), to.y - uy * (arrowLen * 0.55))
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - ux * arrowLen - uy * arrowHalfW, to.y - uy * arrowLen + ux * arrowHalfW)
  ctx.lineTo(to.x - ux * (arrowLen * 0.7), to.y - uy * (arrowLen * 0.7))
  ctx.lineTo(to.x - ux * arrowLen + uy * arrowHalfW, to.y - uy * arrowLen - ux * arrowHalfW)
  ctx.closePath()
  ctx.fill()
}

/** Draws every edge on one screen-space canvas, so a pan repaints pixels instead of re-laying out SVG. */
export const EdgesLayer = memo(function EdgesLayer({
  edges, viewportWidth, viewportHeight, cameraRef, drawRef, className,
}: EdgesLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const colorsRef = useRef<EdgeColors>(DEFAULT_EDGE_COLORS)
  const committedEdges = useMemo(() => edges(null), [edges])
  const latestRef = useRef({ edges, committedEdges, viewportWidth, viewportHeight })
  latestRef.current = { edges, committedEdges, viewportWidth, viewportHeight }

  const draw = useCallback<DrawEdges>((camera = cameraRef.current, overrides) => {
    const canvas = canvasRef.current
    const { edges: listEdges, committedEdges: committed, viewportWidth: width, viewportHeight: height } = latestRef.current
    if (!canvas || width <= 0 || height <= 0) return

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pixelW = Math.max(1, Math.round(width * dpr))
    const pixelH = Math.max(1, Math.round(height * dpr))
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW
      canvas.height = pixelH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, pixelW, pixelH)

    const current = overrides && overrides.size > 0 ? listEdges(overrides) : committed
    const visible = visibleWorldRect(width, height, camera, 36)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.lineCap = 'round'
    for (const edge of current) {
      if (boxIntersectsRect(edge.geometry.bounds, visible)) drawEdge(ctx, edge, camera, colorsRef.current)
    }
    ctx.globalAlpha = 1
  }, [cameraRef])

  useLayoutEffect(() => {
    if (drawRef) drawRef.current = draw
    return () => {
      if (drawRef && drawRef.current === draw) drawRef.current = null
    }
  }, [draw, drawRef])

  const repaint = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof getComputedStyle !== 'function') return
    const style = getComputedStyle(canvas)
    colorsRef.current = {
      normal: style.color || DEFAULT_EDGE_COLORS.normal,
      active: style.borderTopColor || DEFAULT_EDGE_COLORS.active,
    }
    draw()
  }, [draw])

  // A page that turns off all transitions still shows most changes of its theme here.
  useEffect(() => {
    repaint()
    const root = canvasRef.current?.ownerDocument?.documentElement
    const observer = root && typeof MutationObserver !== 'undefined' ? new MutationObserver(repaint) : null
    observer?.observe(root!, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'] })
    const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined
    media?.addEventListener?.('change', repaint)
    return () => {
      observer?.disconnect()
      media?.removeEventListener?.('change', repaint)
    }
  }, [repaint])

  useLayoutEffect(() => {
    draw()
  }, [committedEdges, draw])

  // Nothing is in transition on a hidden canvas. Whatever has changed there shows as soon as it has a size again.
  useLayoutEffect(() => {
    repaint()
  }, [viewportWidth, viewportHeight, repaint])

  // Whatever changes the colors, wherever on the page, a transition ends once they have changed.
  return <canvas ref={canvasRef} className={className} style={{ transition: 'color 1ms, border-color 1ms' }} onTransitionEnd={repaint} aria-hidden="true" />
})

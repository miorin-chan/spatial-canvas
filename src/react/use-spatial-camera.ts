import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import {
  boxVisibleInViewport, clampZoom, fitBoundsCamera, focusNearestCamera, focusTopReadableCamera, focusWorldPoint,
  gridStepForZoom, snapToDevicePixel, viewportCenterWorldY, wheelZoomFactor, zoomAtPoint,
  type Box, type Camera, type ViewportInsets,
} from '../core/geometry.js'
import { createZoomScaleRegistry, type ZoomScaleRegistry } from './zoom-registry.js'

/** `interactive` moves follow a pointer or wheel and settle on their own; `immediate` moves commit at once. */
export type CameraMotion = 'immediate' | 'interactive'

export interface ViewportSize {
  readonly width: number
  readonly height: number
}

export interface ViewportRect extends ViewportSize {
  readonly left: number
  readonly top: number
}

export interface SpatialCameraOptions {
  readonly initialCamera?: Camera
  /** Screen margins covered by chrome; focusing and fitting keep content clear of them. */
  readonly getInsets?: () => ViewportInsets
  /** Runs in the same frame that moves the world, so overlays drawn in screen space stay aligned with it. */
  readonly onFrame?: (camera: Camera) => void
  /** Returns true when the element under the pointer should scroll itself instead of panning the canvas. */
  readonly keepsWheel?: (event: WheelEvent) => boolean
}

export interface SpatialCamera {
  /** The camera React last committed. It trails `cameraRef` while a gesture is running. */
  readonly camera: Camera
  readonly viewportSize: ViewportSize

  readonly cameraRef: RefObject<Camera>
  readonly movingRef: RefObject<boolean>
  readonly viewportSizeRef: RefObject<ViewportSize>
  readonly viewportRef: RefObject<HTMLDivElement | null>
  readonly worldRef: RefObject<HTMLDivElement | null>
  readonly gridRef: RefObject<HTMLDivElement | null>
  readonly zoomReadoutRef: RefObject<HTMLButtonElement | null>
  readonly zoomRegistry: ZoomScaleRegistry

  readonly getInsets: () => ViewportInsets
  /** Re-reads the viewport position; call it when a gesture starts, in case the page scrolled. */
  readonly syncViewportRect: () => void
  readonly viewportRect: () => ViewportRect | null
  readonly centerWorldY: () => number | undefined

  readonly updateCamera: (next: Camera | ((previous: Camera) => Camera), motion?: CameraMotion) => void
  readonly startPan: (event: { readonly clientX: number; readonly clientY: number; readonly pointerId: number }) => void
  /** Whether a pointer is dragging the canvas right now. */
  readonly isPanning: () => boolean
  readonly subscribeMoveStart: (listener: () => void) => () => void
  readonly subscribeSettle: (listener: () => void) => () => void

  readonly panToBox: (box: Box) => void
  readonly alignTop: (box: Box) => void
  readonly focusTop: (box: Box) => void
  readonly focusNearest: (box: Box, preferredWorldY?: number) => void
  readonly ensureVisible: (box: Box, minZoom?: number) => void
  readonly fitBoxes: (boxes: readonly Box[]) => void
  readonly zoomBy: (factor: number | 'reset') => void

  /** Styles for the world and grid elements at the live camera, for use while rendering. */
  readonly worldStyle: () => CSSProperties
  readonly gridStyle: () => CSSProperties
}

const PAN_SETTLE_MS = 150
const ZOOM_SETTLE_MS = 220
/** A long pan commits to React this often, so content entering the viewport mounts before the pan ends. */
const PAN_COMMIT_INTERVAL_MS = 360
const PAN_COMMIT_DISTANCE = 720

const NO_INSETS: ViewportInsets = { top: 0, right: 0, bottom: 0, left: 0 }

function worldTransform(camera: Camera, moving: boolean): string {
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1
  const x = moving ? camera.x : snapToDevicePixel(camera.x, dpr)
  const y = moving ? camera.y : snapToDevicePixel(camera.y, dpr)
  return `translate3d(${x}px, ${y}px, 0) scale(${camera.zoom})`
}

function gridTransform(camera: Camera, step: number): string {
  const wrap = (value: number) => ((value % step) + step) % step
  return `translate3d(${wrap(camera.x)}px, ${wrap(camera.y)}px, 0)`
}

/**
 * Camera state machine of a spatial canvas.
 *
 * Gestures write transforms straight to the world and grid elements once per frame. React learns about the
 * camera only when the motion settles, or occasionally during a long pan, so panning never waits for a render.
 */
export function useSpatialCamera(options: SpatialCameraOptions = {}): SpatialCamera {
  const optionsRef = useRef(options)
  optionsRef.current = options

  const [camera, setCamera] = useState<Camera>(() => options.initialCamera ?? { x: 0, y: 0, zoom: 1 })
  const [viewportSize, setViewportSize] = useState<ViewportSize>({ width: 0, height: 0 })
  const viewportSizeRef = useRef(viewportSize)
  viewportSizeRef.current = viewportSize

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const worldRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const zoomReadoutRef = useRef<HTMLButtonElement | null>(null)

  const cameraRef = useRef(camera)
  const committedRef = useRef(camera)
  const movingRef = useRef(false)
  const motionRef = useRef<'pan' | 'zoom'>('pan')
  const gridStepRef = useRef(gridStepForZoom(camera.zoom))
  const frameRef = useRef(0)
  const settleTimerRef = useRef<number | undefined>(undefined)
  const lastCommitRef = useRef(0)
  const rectRef = useRef<ViewportRect | null>(null)
  const stopPanRef = useRef<(() => void) | null>(null)
  const zoomRegistry = useMemo(() => createZoomScaleRegistry(camera.zoom), [])

  const moveStartListenersRef = useRef(new Set<() => void>())
  const settleListenersRef = useRef(new Set<() => void>())

  const subscribeMoveStart = useCallback((listener: () => void) => {
    moveStartListenersRef.current.add(listener)
    return () => {
      moveStartListenersRef.current.delete(listener)
    }
  }, [])

  const subscribeSettle = useCallback((listener: () => void) => {
    settleListenersRef.current.add(listener)
    return () => {
      settleListenersRef.current.delete(listener)
    }
  }, [])

  const applyToDom = useCallback((next: Camera, moving: boolean) => {
    if (worldRef.current) worldRef.current.style.transform = worldTransform(next, moving)
    zoomRegistry.setZoom(next.zoom)
    const grid = gridRef.current
    if (grid) {
      const step = gridStepForZoom(next.zoom)
      if (!moving && gridStepRef.current !== step) {
        gridStepRef.current = step
        grid.style.backgroundSize = `${step}px ${step}px`
      }
      grid.style.transform = gridTransform(next, gridStepRef.current)
    }
    if (zoomReadoutRef.current) zoomReadoutRef.current.textContent = `${Math.round(next.zoom * 100)}%`
    optionsRef.current.onFrame?.(next)
  }, [zoomRegistry])

  const updateCamera = useCallback((
    nextOrFn: Camera | ((previous: Camera) => Camera),
    motion: CameraMotion = 'immediate',
  ) => {
    const previous = cameraRef.current
    const next = typeof nextOrFn === 'function' ? nextOrFn(previous) : nextOrFn
    const zooms = Math.abs(next.zoom - previous.zoom) > 1e-6
    cameraRef.current = next
    if (!frameRef.current) {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = 0
        applyToDom(cameraRef.current, movingRef.current)
      })
    }
    if (motion === 'immediate') {
      movingRef.current = false
      motionRef.current = 'pan'
      window.clearTimeout(settleTimerRef.current)
      committedRef.current = next
      setCamera(next)
      for (const listener of settleListenersRef.current) listener()
      return
    }

    const wasMoving = movingRef.current
    movingRef.current = true
    if (zooms) motionRef.current = 'zoom'
    else if (!wasMoving) motionRef.current = 'pan'
    if (!wasMoving) {
      for (const listener of moveStartListenersRef.current) listener()
    }

    const now = performance.now()
    const committed = committedRef.current
    if (
      Math.abs(next.zoom - committed.zoom) <= 0.001
      && now - lastCommitRef.current >= PAN_COMMIT_INTERVAL_MS
      && (Math.abs(next.x - committed.x) >= PAN_COMMIT_DISTANCE || Math.abs(next.y - committed.y) >= PAN_COMMIT_DISTANCE)
    ) {
      lastCommitRef.current = now
      committedRef.current = next
      startTransition(() => setCamera(next))
    }

    window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      movingRef.current = false
      motionRef.current = 'pan'
      applyToDom(cameraRef.current, false)
      committedRef.current = cameraRef.current
      setCamera(cameraRef.current)
      for (const listener of settleListenersRef.current) listener()
    }, motionRef.current === 'zoom' ? ZOOM_SETTLE_MS : PAN_SETTLE_MS)
  }, [applyToDom])

  const syncViewportRect = useCallback(() => {
    if (viewportRef.current) rectRef.current = viewportRef.current.getBoundingClientRect()
  }, [])

  const viewportRect = useCallback((): ViewportRect | null => {
    if (!rectRef.current) syncViewportRect()
    return rectRef.current
  }, [syncViewportRect])

  const getInsets = useCallback((): ViewportInsets => optionsRef.current.getInsets?.() ?? NO_INSETS, [])

  const centerWorldY = useCallback(
    () => viewportCenterWorldY(cameraRef.current, viewportSizeRef.current.height, getInsets()),
    [getInsets],
  )

  /** Moves the camera to where `locate` puts it, unless the viewport has no size yet. */
  const moveTo = useCallback((
    locate: (previous: Camera, width: number, height: number, insets: ViewportInsets) => Camera,
  ) => {
    const { width, height } = viewportSizeRef.current
    if (width <= 0 || height <= 0) return
    const insets = getInsets()
    updateCamera((previous) => locate(previous, width, height, insets), 'immediate')
  }, [getInsets, updateCamera])

  const centerOn = useCallback((box: Box, minZoom: number) => {
    moveTo((previous, width, height, insets) => focusWorldPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
      width,
      height,
      Math.max(minZoom, previous.zoom),
      insets,
    ))
  }, [moveTo])

  const panToBox = useCallback((box: Box) => centerOn(box, 0.75), [centerOn])

  const alignTop = useCallback((box: Box) => {
    moveTo((previous, width, _height, insets) => {
      const zoom = clampZoom(Math.max(0.75, previous.zoom))
      const availW = Math.max(80, width - (insets.left ?? 0) - (insets.right ?? 0))
      return {
        x: Math.round((insets.left ?? 0) + availW / 2 - (box.x + box.width / 2) * zoom),
        y: Math.round((insets.top ?? 0) + 20 - box.y * zoom),
        zoom,
      }
    })
  }, [moveTo])

  const focusTop = useCallback((box: Box) => {
    moveTo((previous, width, height, insets) => (
      focusTopReadableCamera(box, width, height, insets, Math.max(1, previous.zoom))
    ))
  }, [moveTo])

  const focusNearest = useCallback((box: Box, preferredWorldY?: number) => {
    moveTo((previous, width, height, insets) => (
      focusNearestCamera(box, width, height, previous, insets, preferredWorldY)
    ))
  }, [moveTo])

  const ensureVisible = useCallback((box: Box, minZoom = 0.75) => {
    const { width, height } = viewportSizeRef.current
    const current = cameraRef.current
    if (current.zoom < minZoom || !boxVisibleInViewport(box, width, height, current, getInsets())) {
      centerOn(box, minZoom)
    }
  }, [centerOn, getInsets])

  const fitBoxes = useCallback((boxes: readonly Box[]) => {
    const { width, height } = viewportSizeRef.current
    updateCamera(fitBoundsCamera(boxes, width, height, getInsets()), 'immediate')
  }, [getInsets, updateCamera])

  const zoomBy = useCallback((factor: number | 'reset') => {
    const rect = viewportRect()
    if (!rect) {
      if (factor === 'reset') updateCamera((previous) => ({ ...previous, zoom: clampZoom(1) }), 'immediate')
      return
    }
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    updateCamera(
      (previous) => zoomAtPoint(previous, factor === 'reset' ? 1 / previous.zoom : factor, centerX, centerY, rect),
      'immediate',
    )
  }, [updateCamera, viewportRect])

  const startPan = useCallback((
    event: { readonly clientX: number; readonly clientY: number; readonly pointerId: number },
  ) => {
    stopPanRef.current?.()
    const origin = cameraRef.current
    const { clientX, clientY, pointerId } = event
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return
      updateCamera((previous) => ({
        ...previous,
        x: origin.x + move.clientX - clientX,
        y: origin.y + move.clientY - clientY,
      }), 'interactive')
    }
    const stop = () => {
      stopPanRef.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    const onEnd = (end: PointerEvent) => {
      if (end.pointerId !== pointerId) return
      stop()
      updateCamera(cameraRef.current, 'immediate')
    }
    stopPanRef.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }, [updateCamera])

  const isPanning = useCallback(() => stopPanRef.current !== null, [])

  useEffect(() => () => {
    stopPanRef.current?.()
    if (frameRef.current) window.cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    window.clearTimeout(settleTimerRef.current)
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      syncViewportRect()
      setViewportSize({
        width: Math.floor(entry!.contentRect.width),
        height: Math.floor(entry!.contentRect.height),
      })
    })
    observer.observe(el)
    window.addEventListener('resize', syncViewportRect)
    syncViewportRect()
    setViewportSize({ width: el.clientWidth, height: el.clientHeight })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', syncViewportRect)
    }
  }, [syncViewportRect])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const rect = viewportRect()
        if (!rect) return
        const factor = wheelZoomFactor(event.deltaY, event.deltaMode)
        updateCamera((previous) => zoomAtPoint(previous, factor, event.clientX, event.clientY, rect), 'interactive')
        return
      }
      if (optionsRef.current.keepsWheel?.(event)) return
      event.preventDefault()
      updateCamera((previous) => ({
        ...previous,
        x: previous.x - event.deltaX,
        y: previous.y - event.deltaY,
      }), 'interactive')
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [updateCamera, viewportRect])

  const worldStyle = useCallback((): CSSProperties => ({
    transform: worldTransform(cameraRef.current, movingRef.current),
  }), [])

  const gridStyle = useCallback((): CSSProperties => ({
    backgroundSize: `${gridStepRef.current}px ${gridStepRef.current}px`,
    transform: gridTransform(cameraRef.current, gridStepRef.current),
  }), [])

  return {
    camera, viewportSize,
    cameraRef, movingRef, viewportSizeRef, viewportRef, worldRef, gridRef, zoomReadoutRef, zoomRegistry,
    getInsets, syncViewportRect, viewportRect, centerWorldY,
    updateCamera, startPan, isPanning, subscribeMoveStart, subscribeSettle,
    panToBox, alignTop, focusTop, focusNearest, ensureVisible, fitBoxes, zoomBy,
    worldStyle, gridStyle,
  }
}

import { useCallback, useEffect, useRef, useState } from 'react'

export interface MediaTransform {
  scale: number
  x: number
  y: number
  rotation: number
}

const INITIAL: MediaTransform = { scale: 1, x: 0, y: 0, rotation: 0 }

export interface UseMediaZoomOptions {
  minScale?: number
  maxScale?: number
  /** Resets scale, pan and rotation whenever this key changes (e.g. entry.id). */
  resetKey?: string
}

/**
 * Shared zoom, pan and rotation controller for both images and videos.
 *
 * Uses a native non-passive wheel listener so wheel zooming never leaks scroll
 * into the surrounding page, and keeps scale + offset in one atomic state
 * object so pointer-anchored zooming stays exact under React StrictMode.
 */
export function useMediaZoom({
  minScale = 0.25,
  maxScale = 16,
  resetKey,
}: UseMediaZoomOptions = {}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [transform, setTransform] = useState<MediaTransform>(INITIAL)
  const [isDragging, setIsDragging] = useState(false)

  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const didDragRef = useRef(false)

  const reset = useCallback(() => {
    setTransform(INITIAL)
    dragRef.current = null
    setIsDragging(false)
  }, [])

  useEffect(() => {
    reset()
  }, [resetKey, reset])

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const stage = stageRef.current
      setTransform((prev) => {
        const rawNext = Math.max(minScale, Math.min(maxScale, prev.scale * factor))
        // Gently snap back to 100% when passing close to 1x so returning to fit
        // feels decisive instead of hovering at 98% or 103%.
        const nextScale = Math.abs(rawNext - 1) < 0.035 && prev.scale !== 1 ? 1 : rawNext
        if (nextScale === prev.scale) return prev

        if (nextScale <= 1) {
          return { ...prev, scale: nextScale, x: 0, y: 0 }
        }

        const ratio = nextScale / prev.scale
        if (stage && clientX !== undefined && clientY !== undefined) {
          const rect = stage.getBoundingClientRect()
          const px = clientX - rect.left - rect.width / 2
          const py = clientY - rect.top - rect.height / 2
          return {
            ...prev,
            scale: nextScale,
            x: px - (px - prev.x) * ratio,
            y: py - (py - prev.y) * ratio,
          }
        }
        return {
          ...prev,
          scale: nextScale,
          x: prev.x * ratio,
          y: prev.y * ratio,
        }
      })
    },
    [minScale, maxScale],
  )

  const zoomIn = useCallback(() => zoomAt(1.35), [zoomAt])
  const zoomOut = useCallback(() => zoomAt(1 / 1.35), [zoomAt])
  const rotateCW = useCallback(() => {
    setTransform((prev) => ({ ...prev, rotation: (prev.rotation + 90) % 360 }))
  }, [])

  // Native non-passive wheel listener: React synthetic onWheel is passive in
  // modern browsers, which ignores preventDefault() and lets parent panes scroll.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const delta = -e.deltaY
      if (delta === 0) return
      const factor = e.ctrlKey
        ? Math.exp(Math.max(-0.35, Math.min(0.35, delta * 0.012)))
        : delta > 0
          ? 1.18
          : 1 / 1.18
      zoomAt(factor, e.clientX, e.clientY)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [zoomAt])

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0 || transform.scale <= 1) return
      const target = e.target as HTMLElement
      if (target.closest('button, input, a')) return

      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: transform.x,
        originY: transform.y,
        moved: false,
      }
      didDragRef.current = false
      setIsDragging(true)
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    },
    [transform.scale, transform.x, transform.y],
  )

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!drag.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
      drag.moved = true
      didDragRef.current = true
    }
    if (!drag.moved) return
    setTransform((prev) => ({
      ...prev,
      x: drag.originX + dx,
      y: drag.originY + dy,
    }))
  }, [])

  const endDrag = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    setIsDragging(false)
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    }
  }, [])

  const onDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('button, input, a')) return
      if (transform.scale > 1.05 || transform.scale < 0.95) {
        reset()
      } else {
        zoomAt(2.5, e.clientX, e.clientY)
      }
    },
    [transform.scale, reset, zoomAt],
  )

  /** Returns true once if the preceding pointer interaction was a pan drag,
   *  letting click handlers (like video play/pause) ignore drag releases. */
  const consumeDrag = useCallback(() => {
    if (!didDragRef.current) return false
    didDragRef.current = false
    return true
  }, [])

  const isModified = Math.abs(transform.scale - 1) > 0.01 || transform.rotation !== 0

  const mediaStyle: React.CSSProperties = {
    transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale}) rotate(${transform.rotation}deg)`,
    transition: isDragging ? 'none' : 'transform 130ms var(--ease-out-soft)',
    willChange: 'transform',
  }

  return {
    stageRef,
    transform,
    isDragging,
    isModified,
    mediaStyle,
    zoomAt,
    zoomIn,
    zoomOut,
    rotateCW,
    reset,
    consumeDrag,
    stageHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onDoubleClick,
    },
  }
}

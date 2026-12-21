import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Maximize, Minus, Plus, RefreshCw, RotateCw } from 'lucide-react'
import type { ViewerProps } from './PreviewModal'
import { Button, IconButton, Spinner } from '../primitives'
import { useMediaZoom } from './useMediaZoom'

/**
 * Image viewer with cursor-anchored wheel zoom, drag panning and rotation.
 */
export default function ImageView({ entry, link }: ViewerProps) {
  const imgRef = useRef<HTMLImageElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)

  const zoom = useMediaZoom({ minScale: 0.1, maxScale: 16, resetKey: entry.id })
  const src = retryTick > 0 ? `${link.url}&_r=${retryTick}` : link.url

  useEffect(() => {
    setRetryTick(0)
  }, [entry.id])

  useEffect(() => {
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true)
      setFailed(false)
      setNatural({ width: img.naturalWidth, height: img.naturalHeight })
    } else {
      setLoaded(false)
      setFailed(false)
      setNatural(null)
    }
  }, [entry.id, src])

  return (
    <div className="flex h-full flex-col">
      <div
        ref={zoom.stageRef}
        {...zoom.stageHandlers}
        className={clsx(
          'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[var(--sunk)] select-none',
          zoom.transform.scale > 1
            ? zoom.isDragging
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-zoom-in',
        )}
      >
        {!loaded && !failed && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <Spinner className="size-5" />
          </div>
        )}

        {failed ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center">
            <p className="text-sm text-[var(--muted)]">图片加载失败</p>
            <Button
              variant="outline"
              icon={<RefreshCw size={14} />}
              onClick={() => {
                setFailed(false)
                setLoaded(false)
                setRetryTick((n) => n + 1)
              }}
            >
              重试
            </Button>
          </div>
        ) : (
          <img
            ref={imgRef}
            key={`${entry.id}-${src}`}
            src={src}
            alt={entry.name}
            draggable={false}
            onLoad={(e) => {
              setLoaded(true)
              setFailed(false)
              setNatural({
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              })
            }}
            onError={() => {
              setLoaded(false)
              setFailed(true)
            }}
            style={zoom.mediaStyle}
            className={clsx(
              'max-h-full max-w-full select-none object-contain transition-opacity duration-200',
              loaded ? 'opacity-100' : 'opacity-0',
            )}
          />
        )}

        {zoom.isModified && (
          <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)]/90 px-2.5 py-1 text-xs shadow-sm backdrop-blur">
            <span className="tabular-nums font-medium">{Math.round(zoom.transform.scale * 100)}%</span>
            {zoom.transform.rotation !== 0 && (
              <span className="tabular-nums text-[var(--muted)]">{zoom.transform.rotation}°</span>
            )}
            <button
              type="button"
              onClick={zoom.reset}
              className="ml-0.5 rounded-full px-1.5 text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--selected-soft)]"
            >
              重置
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
        <IconButton label="缩小" onClick={zoom.zoomOut}>
          <Minus size={15} />
        </IconButton>
        <button
          type="button"
          onClick={zoom.reset}
          title="点击重置缩放"
          className="w-14 rounded px-1 py-1 text-center text-xs tabular-nums text-[var(--muted)] transition-colors hover:bg-[var(--sunk)] hover:text-[var(--ink)]"
        >
          {Math.round(zoom.transform.scale * 100)}%
        </button>
        <IconButton label="放大" onClick={zoom.zoomIn}>
          <Plus size={15} />
        </IconButton>
        <IconButton label="顺时针旋转 90°" onClick={zoom.rotateCW}>
          <RotateCw size={15} />
        </IconButton>
        <IconButton label="适应窗口" onClick={zoom.reset}>
          <Maximize size={15} />
        </IconButton>
        <span className="hidden pl-2 text-[11px] text-[var(--faint)] sm:inline">
          滚轮缩放 · 放大后拖拽平移
        </span>
        {natural && (
          <span className="ml-auto text-xs tabular-nums text-[var(--faint)]">
            {natural.width} × {natural.height}
          </span>
        )}
      </div>
    </div>
  )
}

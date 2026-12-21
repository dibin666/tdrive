import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Rewind,
  RotateCw,
  FastForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { ViewerProps } from './PreviewModal'
import { formatTimestamp } from '../../lib/format'
import { Button, IconButton, Spinner } from '../primitives'
import { useMediaZoom } from './useMediaZoom'

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]

/**
 * Video previewer with cursor-anchored wheel zoom, drag panning and rotation.
 *
 * Player controls live in a dedicated unscaled bar below the viewport stage so
 * zooming a video to 300% never scales or clips the scrub bar and buttons off
 * screen.
 */
export default function VideoView({ entry, link, onDownload }: ViewerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const seekBarRef = useRef<HTMLDivElement>(null)
  const clickTimerRef = useRef<number | null>(null)

  const zoom = useMediaZoom({ minScale: 0.5, maxScale: 12, resetKey: entry.id })

  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedEnd, setBufferedEnd] = useState(0)
  const [volume, setVolume] = useState(() => {
    const saved = Number(localStorage.getItem('tdrive.videoVolume'))
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1
  })
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(1)
  const [loop, setLoop] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null)
  const [noVideoTrack, setNoVideoTrack] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [hoverTime, setHoverTime] = useState<{ pct: number; time: number } | null>(null)
  const scrubbingRef = useRef(false)

  useEffect(() => {
    setPlaying(false)
    setBuffering(true)
    setCurrentTime(0)
    setDuration(0)
    setBufferedEnd(0)
    setDims(null)
    setNoVideoTrack(false)
    setError(null)
    setRate(1)
  }, [entry.id, link.url])

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.volume = volume
    video.muted = muted
  }, [volume, muted, entry.id, retryTick])

  useEffect(() => {
    const video = videoRef.current
    if (video) video.playbackRate = rate
  }, [rate])

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapperRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused || video.ended) {
      void video.play().catch(() => {})
    } else {
      video.pause()
    }
  }, [])

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta))
    setCurrentTime(video.currentTime)
  }, [])

  const seekToClientX = useCallback(
    (clientX: number) => {
      const bar = seekBarRef.current
      const video = videoRef.current
      if (!bar || !video || !duration) return
      const rect = bar.getBoundingClientRect()
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      const target = pct * duration
      video.currentTime = target
      setCurrentTime(target)
    },
    [duration],
  )

  const toggleFullscreen = useCallback(() => {
    const el = wrapperRef.current
    if (!el) return
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {})
    } else {
      void el.requestFullscreen?.().catch(() => {})
    }
  }, [])

  const togglePiP = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (document.pictureInPictureElement === video) {
      void document.exitPictureInPicture().catch(() => {})
    } else {
      void video.requestPictureInPicture?.().catch(() => {})
    }
  }, [])

  const cycleRate = useCallback(() => {
    setRate((prev) => {
      const idx = SPEEDS.indexOf(prev)
      return SPEEDS[(idx + 1) % SPEEDS.length]
    })
  }, [])

  // Keyboard controls while focus is inside the video wrapper.
  const onWrapperKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        togglePlay()
      } else if (e.key === 'ArrowLeft' && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        seekBy(-5)
      } else if (e.key === 'ArrowRight' && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        seekBy(5)
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        setMuted((v) => !v)
      } else if (e.key === '0') {
        zoom.reset()
      } else if (e.key === '+' || e.key === '=') {
        zoom.zoomIn()
      } else if (e.key === '-') {
        zoom.zoomOut()
      }
    },
    [seekBy, togglePlay, zoom],
  )

  const handleStageClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('button, input, a')) return
      if (zoom.consumeDrag()) return

      // Brief delay lets a double-click zoom without toggling play/pause twice.
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current)
        clickTimerRef.current = null
        return
      }
      clickTimerRef.current = window.setTimeout(() => {
        clickTimerRef.current = null
        togglePlay()
      }, 190)
    },
    [togglePlay, zoom],
  )

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current)
        clickTimerRef.current = null
      }
      zoom.stageHandlers.onDoubleClick(e)
    },
    [zoom.stageHandlers],
  )

  const updateBuffered = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.buffered.length) return
    const end = video.buffered.end(video.buffered.length - 1)
    setBufferedEnd(end)
  }, [])

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0
  const src = retryTick > 0 ? `${link.url}&_r=${retryTick}` : link.url
  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled)

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      onKeyDown={onWrapperKeyDown}
      className="flex h-full flex-col bg-[var(--bg)] outline-none"
    >
      {/* Zoomable video viewport */}
      <div
        ref={zoom.stageRef}
        onPointerDown={zoom.stageHandlers.onPointerDown}
        onPointerMove={zoom.stageHandlers.onPointerMove}
        onPointerUp={zoom.stageHandlers.onPointerUp}
        onPointerCancel={zoom.stageHandlers.onPointerCancel}
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        className={clsx(
          'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black select-none',
          zoom.transform.scale > 1
            ? zoom.isDragging
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-pointer',
        )}
      >
        {error ? (
          <div
            className="z-20 mx-4 max-w-sm rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--surface)] p-5 text-center shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <AlertTriangle size={24} className="mx-auto mb-2.5 text-[var(--color-warn)]" />
            <p className="text-sm font-medium text-[var(--ink)]">浏览器无法播放此视频</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{error}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="outline"
                icon={<RefreshCw size={14} />}
                onClick={() => {
                  setError(null)
                  setBuffering(true)
                  setRetryTick((n) => n + 1)
                }}
              >
                重试
              </Button>
              <Button
                variant="outline"
                icon={<ExternalLink size={14} />}
                onClick={() => window.open(link.url, '_blank')}
              >
                新标签打开
              </Button>
              <Button
                variant="primary"
                icon={<Download size={14} />}
                onClick={() => (onDownload ? onDownload(entry) : window.open(link.download, '_blank'))}
              >
                下载
              </Button>
            </div>
          </div>
        ) : (
          <video
            key={`${entry.id}-${retryTick}`}
            ref={videoRef}
            src={src}
            playsInline
            autoPlay
            loop={loop}
            preload="metadata"
            style={zoom.mediaStyle}
            className="max-h-full max-w-full select-none object-contain"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              setDuration(Number.isFinite(v.duration) ? v.duration : 0)
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDims({ width: v.videoWidth, height: v.videoHeight })
                setNoVideoTrack(false)
              }
              updateBuffered()
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget
              setBuffering(false)
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDims({ width: v.videoWidth, height: v.videoHeight })
                setNoVideoTrack(false)
              } else if (v.duration > 0) {
                setNoVideoTrack(true)
              }
            }}
            onResize={(e) => {
              const v = e.currentTarget
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDims({ width: v.videoWidth, height: v.videoHeight })
                setNoVideoTrack(false)
              }
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onWaiting={() => setBuffering(true)}
            onCanPlay={() => setBuffering(false)}
            onPlaying={() => setBuffering(false)}
            onTimeUpdate={(e) => {
              if (!scrubbingRef.current) setCurrentTime(e.currentTarget.currentTime)
              updateBuffered()
            }}
            onProgress={updateBuffered}
            onError={(e) => {
              setBuffering(false)
              setPlaying(false)
              const code = e.currentTarget.error?.code
              if (code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
                setError('当前浏览器不支持该视频封装或音视频编码，建议下载后使用本地播放器（如 VLC / PotPlayer / IINA）观看。')
              } else if (code === MediaError.MEDIA_ERR_NETWORK) {
                setError('视频流加载中断，请检查网络或点击重试。')
              } else {
                setError('视频解码失败，该格式可能不受当前浏览器支持，可下载到本地观看。')
              }
            }}
          />
        )}

        {buffering && !error && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="rounded-full bg-black/55 p-3 backdrop-blur-sm">
              <Spinner className="size-5 !text-white" />
            </div>
          </div>
        )}

        {!playing && !buffering && !error && (
          <button
            type="button"
            aria-label="播放"
            onClick={(e) => {
              e.stopPropagation()
              togglePlay()
            }}
            className="absolute z-10 flex size-14 items-center justify-center rounded-full bg-black/55 text-white shadow-lg backdrop-blur-sm transition-transform hover:scale-105 hover:bg-black/75"
          >
            <Play size={24} className="translate-x-0.5" fill="currentColor" />
          </button>
        )}

        {noVideoTrack && !error && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-md items-center gap-2 rounded-[var(--radius-control)] border border-white/15 bg-black/75 px-3 py-2 text-xs text-white/90 backdrop-blur"
          >
            <AlertTriangle size={14} className="shrink-0 text-[var(--color-clay)]" />
            <span className="min-w-0 flex-1">
              浏览器未能解码视频画面（仅音频或编码不受支持），建议下载到本地观看。
            </span>
          </div>
        )}

        {zoom.isModified && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 text-xs text-white shadow-sm backdrop-blur"
          >
            <span className="tabular-nums font-medium">{Math.round(zoom.transform.scale * 100)}%</span>
            {zoom.transform.rotation !== 0 && (
              <span className="tabular-nums text-white/70">{zoom.transform.rotation}°</span>
            )}
            <button
              type="button"
              onClick={zoom.reset}
              className="ml-0.5 rounded px-1 text-[11px] text-[var(--color-clay)] hover:bg-white/10"
            >
              重置
            </button>
          </div>
        )}
      </div>

      {/* Dedicated unscaled controls & zoom bar */}
      <div className="shrink-0 border-t border-[var(--line)] bg-[var(--bg)] px-3 pb-2 pt-1.5">
        {/* Scrubbable timeline */}
        <div
          ref={seekBarRef}
          role="slider"
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration)}
          aria-valuenow={Math.floor(currentTime)}
          tabIndex={0}
          className="group/seek relative flex h-4 cursor-pointer items-center touch-none"
          onPointerDown={(e) => {
            scrubbingRef.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            seekToClientX(e.clientX)
          }}
          onPointerMove={(e) => {
            const bar = seekBarRef.current
            if (bar && duration > 0) {
              const rect = bar.getBoundingClientRect()
              const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
              setHoverTime({ pct: pct * 100, time: pct * duration })
            }
            if (scrubbingRef.current) seekToClientX(e.clientX)
          }}
          onPointerUp={(e) => {
            scrubbingRef.current = false
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
          }}
          onPointerLeave={() => {
            if (!scrubbingRef.current) setHoverTime(null)
          }}
        >
          {hoverTime && (
            <div
              className="pointer-events-none absolute -top-6 z-20 -translate-x-1/2 rounded bg-[var(--ink)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--bg)] shadow"
              style={{ left: `${Math.max(4, Math.min(96, hoverTime.pct))}%` }}
            >
              {formatTimestamp(hoverTime.time)}
            </div>
          )}
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--sunk)] transition-[height] group-hover/seek:h-1.5">
            <div
              className="absolute inset-y-0 left-0 bg-[var(--line-strong)]"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-[var(--color-clay)]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div
            className="pointer-events-none absolute size-3 -translate-x-1/2 rounded-full bg-[var(--color-clay)] opacity-0 shadow-sm transition-opacity group-hover/seek:opacity-100"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Playback transport row */}
        <div className="mt-0.5 flex flex-wrap items-center gap-0.5">
          <IconButton label={playing ? '暂停' : '播放'} onClick={togglePlay} className="!p-1.5">
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </IconButton>
          <IconButton label="后退 5 秒" onClick={() => seekBy(-5)} className="!p-1.5">
            <Rewind size={13} />
          </IconButton>
          <IconButton label="前进 5 秒" onClick={() => seekBy(5)} className="!p-1.5">
            <FastForward size={13} />
          </IconButton>

          <span className="px-1 text-[11px] tabular-nums text-[var(--muted)]">
            {formatTimestamp(currentTime)} / {formatTimestamp(duration)}
          </span>

          <div className="ml-auto flex items-center gap-0.5">
            <IconButton
              label={muted || volume === 0 ? '取消静音' : '静音'}
              onClick={() => setMuted((v) => !v)}
              className="!p-1.5"
            >
              {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </IconButton>
            <input
              type="range"
              aria-label="音量"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const next = Number(e.target.value)
                setVolume(next)
                setMuted(next === 0)
                try {
                  localStorage.setItem('tdrive.videoVolume', String(next))
                } catch {
                  /* ignore */
                }
              }}
              className="hidden h-1 w-14 cursor-pointer appearance-none rounded-full bg-[var(--sunk)] accent-[var(--color-clay)] lg:block"
            />
            <button
              type="button"
              onClick={cycleRate}
              title="切换倍速"
              className="rounded-[var(--radius-control)] px-1.5 py-1 text-[11px] font-medium tabular-nums text-[var(--muted)] transition-colors hover:bg-[var(--sunk)] hover:text-[var(--ink)]"
            >
              {rate}x
            </button>
            <IconButton
              label={loop ? '关闭循环' : '循环播放'}
              onClick={() => setLoop((v) => !v)}
              className={clsx('!p-1.5', loop && 'bg-[var(--clay-soft)] !text-[var(--color-clay)]')}
            >
              <Repeat size={13} />
            </IconButton>
            {pipSupported && (
              <IconButton label="画中画" onClick={togglePiP} className="!p-1.5">
                <PictureInPicture2 size={13} />
              </IconButton>
            )}
            <IconButton label={isFullscreen ? '退出全屏' : '全屏'} onClick={toggleFullscreen} className="!p-1.5">
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </IconButton>
          </div>
        </div>

        {/* Zoom & rotation row (always tidy and aligned with ImageView) */}
        <div className="mt-1 flex items-center gap-0.5 border-t border-[var(--line)]/60 pt-1">
          <IconButton label="缩小画面" onClick={zoom.zoomOut} className="!p-1">
            <Minus size={13} />
          </IconButton>
          <button
            type="button"
            onClick={zoom.reset}
            title="点击重置缩放（支持滚轮放大与拖拽平移）"
            className="w-11 rounded px-1 py-0.5 text-center text-[11px] tabular-nums text-[var(--muted)] transition-colors hover:bg-[var(--sunk)] hover:text-[var(--ink)]"
          >
            {Math.round(zoom.transform.scale * 100)}%
          </button>
          <IconButton label="放大画面" onClick={zoom.zoomIn} className="!p-1">
            <Plus size={13} />
          </IconButton>
          <IconButton label="旋转 90°" onClick={zoom.rotateCW} className="!p-1">
            <RotateCw size={13} />
          </IconButton>
          <IconButton label="适应窗口" onClick={zoom.reset} className="!p-1">
            <Maximize size={13} />
          </IconButton>
          <span className="hidden pl-1.5 text-[11px] text-[var(--faint)] xl:inline">
            滚轮缩放 · 拖拽平移
          </span>
          {dims && (
            <span className="ml-auto text-[11px] tabular-nums text-[var(--faint)]">
              {dims.width} × {dims.height}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

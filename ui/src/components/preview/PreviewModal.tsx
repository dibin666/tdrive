import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react'
import { request, type Entry } from '../../lib/api'
import { formatBytes, formatDate, isPreviewable, kindOf, type FileKind } from '../../lib/format'
import { EntryIcon } from '../icons'
import { IconButton, Spinner } from '../primitives'

export interface PreviewLink {
  url: string
  download: string
}

/** Each renderer is loaded on demand so pdf.js, shiki, mammoth and SheetJS stay
 *  out of the initial bundle. */
const VIEWERS: Partial<Record<FileKind, ReturnType<typeof lazy>>> = {
  image: lazy(() => import('./ImageView')),
  video: lazy(() => import('./VideoView')),
  audio: lazy(() => import('./AudioView')),
  pdf: lazy(() => import('./PdfView')),
  text: lazy(() => import('./CodeView')),
  code: lazy(() => import('./CodeView')),
  subtitle: lazy(() => import('./CodeView')),
  markdown: lazy(() => import('./MarkdownView')),
  sheet: lazy(() => import('./SheetView')),
  doc: lazy(() => import('./DocView')),
  archive: lazy(() => import('./ArchiveView')),
}

export interface ViewerProps {
  entry: Entry
  link: PreviewLink
  onDownload?: (entry: Entry) => void
}

// Media tokens live for 6 hours on the server; caching them for 4 hours keeps
// flipping back and forth across images and videos in split-view instant.
const LINK_CACHE_TTL_MS = 4 * 60 * 60 * 1000
const linkCache = new Map<string, { link: PreviewLink; expiresAt: number }>()

function getCachedLink(id: string): PreviewLink | null {
  const hit = linkCache.get(id)
  if (!hit) return null
  if (Date.now() > hit.expiresAt) {
    linkCache.delete(id)
    return null
  }
  return hit.link
}

function setCachedLink(id: string, link: PreviewLink) {
  if (linkCache.size > 400) {
    const oldest = linkCache.keys().next().value
    if (oldest) linkCache.delete(oldest)
  }
  linkCache.set(id, { link, expiresAt: Date.now() + LINK_CACHE_TTL_MS })
}

export interface PreviewPaneProps {
  entries: Entry[]
  entry: Entry | null
  onSelectEntry: (next: Entry) => void
  onClose: () => void
  onDownload?: (entry: Entry) => void
  /** When true, renders as a full-screen overlay (used on mobile or when the
   *  user expands the split preview pane). */
  maximized?: boolean
  onToggleMaximize?: () => void
  canMaximize?: boolean
}

/**
 * Side-by-side multimedia preview pane (with optional full-screen expansion).
 *
 * Lives beside the file browser so users can browse nested folders and grids
 * on the left while zooming images, watching videos, or reading documents on
 * the right.
 */
export function PreviewPane({
  entries,
  entry,
  onSelectEntry,
  onClose,
  onDownload,
  maximized = false,
  onToggleMaximize,
  canMaximize = true,
}: PreviewPaneProps) {
  const paneRef = useRef<HTMLDivElement>(null)
  const [fetchedLink, setFetchedLink] = useState<{ id: string; link: PreviewLink } | null>(null)
  const [errorState, setErrorState] = useState<{ id: string; message: string } | null>(null)
  const [showInfo, setShowInfo] = useState(false)

  const kind = useMemo(() => (entry ? kindOf(entry.name, entry.mime) : 'other'), [entry])
  const index = useMemo(
    () => (entry ? entries.findIndex((item) => item.id === entry.id) : -1),
    [entries, entry],
  )

  // Resolve the link strictly for the current entry.id synchronously so a
  // newly selected viewer never receives the previous file's URL for a frame.
  const link: PreviewLink | null = entry
    ? fetchedLink?.id === entry.id
      ? fetchedLink.link
      : getCachedLink(entry.id)
    : null
  const error: string | null = entry && errorState?.id === entry.id ? errorState.message : null

  useEffect(() => {
    if (!entry) return
    const cached = getCachedLink(entry.id)
    if (cached) {
      setFetchedLink({ id: entry.id, link: cached })
      setErrorState(null)
      return
    }

    let cancelled = false
    setErrorState(null)

    request<PreviewLink>(`/files/${entry.id}/link`)
      .then((next) => {
        setCachedLink(entry.id, next)
        if (!cancelled) setFetchedLink({ id: entry.id, link: next })
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorState({
            id: entry.id,
            message: err instanceof Error ? err.message : String(err),
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [entry?.id])

  const step = useCallback(
    (delta: number) => {
      if (entries.length < 2 || index < 0) return
      const next = entries[(index + delta + entries.length) % entries.length]
      if (next) onSelectEntry(next)
    },
    [entries, index, onSelectEntry],
  )

  // Scoped keyboard navigation: in full-screen mode it owns Escape and arrows;
  // in split mode it only reacts when focus is inside the preview pane so it
  // never steals keys from the file browser on the left.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return

      const insidePane = paneRef.current?.contains(document.activeElement) ?? false
      if (!maximized && !insidePane) return

      if (e.key === 'Escape') {
        e.preventDefault()
        if (maximized && onToggleMaximize) onToggleMaximize()
        else onClose()
      } else if (e.key === 'ArrowLeft' && (kind !== 'video' || e.altKey)) {
        e.preventDefault()
        step(-1)
      } else if (e.key === 'ArrowRight' && (kind !== 'video' || e.altKey)) {
        e.preventDefault()
        step(1)
      } else if ((e.key === 'i' || e.key === 'I') && entry) {
        setShowInfo((v) => !v)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [entry, kind, maximized, onClose, onToggleMaximize, step])

  const Viewer = entry ? VIEWERS[kind] : undefined
  const canStep = entries.length > 1 && index >= 0

  return (
    <section
      ref={paneRef}
      tabIndex={-1}
      aria-label="文件预览"
      className={clsx(
        'flex min-h-0 min-w-0 flex-col bg-[var(--surface)] outline-none',
        maximized ? 'fixed inset-0 z-[60] fade-in' : 'h-full w-full',
      )}
    >
      <header className="flex h-[56px] shrink-0 items-center gap-2 border-b border-[var(--line)] bg-[var(--surface)] px-3.5">
        {entry ? (
          <div className="flex min-w-[7rem] flex-1 items-center gap-2.5">
            <EntryIcon name={entry.name} mime={entry.mime} isDir={false} size={20} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-medium leading-tight text-[var(--ink)]" title={entry.name}>
                {entry.name}
              </h2>
              <p className="truncate text-[11.5px] tabular-nums text-[var(--faint)]">
                {formatBytes(entry.size)} · {formatDate(entry.modifiedAt)}
                {entry.segmentCount && entry.segmentCount > 1 ? ` · ${entry.segmentCount} 卷` : ''}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex min-w-[6rem] flex-1 items-center gap-2 text-sm text-[var(--muted)]">
            <Eye size={16} className="shrink-0 text-[var(--faint)]" />
            <span className="truncate font-medium text-[var(--ink)]">预览</span>
          </div>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {canStep && (
            <div className="mr-1 flex h-7 shrink-0 items-center gap-0.5 rounded-full bg-[var(--sunk)] px-1">
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="上一个文件"
                title="上一个文件"
                className="flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-1 text-xs tabular-nums text-[var(--muted)]">
                {index + 1}/{entries.length}
              </span>
              <button
                type="button"
                onClick={() => step(1)}
                aria-label="下一个文件"
                title="下一个文件"
                className="flex size-6 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          {entry && (
            <>
              <IconButton
                label="文件信息"
                active={showInfo}
                onClick={() => setShowInfo((v) => !v)}
                className="!size-8"
              >
                <Info size={15} />
              </IconButton>
              {link && (
                <IconButton label="新标签打开" onClick={() => window.open(link.url, '_blank')} className="!size-8">
                  <ExternalLink size={15} />
                </IconButton>
              )}
              <IconButton
                label="下载"
                onClick={() => (onDownload ? onDownload(entry) : link && window.open(link.download, '_blank'))}
                className="!size-8"
              >
                <Download size={15} />
              </IconButton>
            </>
          )}

          {canMaximize && onToggleMaximize && (
            <IconButton label={maximized ? '退出全屏预览' : '全屏预览'} onClick={onToggleMaximize} className="!size-8">
              {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </IconButton>
          )}

          <IconButton label="关闭预览" onClick={onClose} className="!size-8">
            <X size={16} />
          </IconButton>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {!entry ? (
            <EmptyPreview />
          ) : error ? (
            <Centered>
              <p className="text-sm text-[var(--color-danger)]">{error}</p>
            </Centered>
          ) : !link ? (
            <Centered>
              <Spinner className="size-5" />
            </Centered>
          ) : !Viewer || !isPreviewable(kind) ? (
            <Unsupported entry={entry} link={link} onDownload={onDownload} />
          ) : (
            <Suspense
              fallback={
                <Centered>
                  <Spinner className="size-5" />
                </Centered>
              }
            >
              <Viewer entry={entry} link={link} onDownload={onDownload} />
            </Suspense>
          )}
        </div>

        {showInfo && entry && <InfoPanel entry={entry} onClose={() => setShowInfo(false)} />}
      </div>
    </section>
  )
}

function EmptyPreview() {
  return (
    <Centered>
      <div className="max-w-xs text-center">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-[var(--sunk)] text-[var(--faint)]">
          <Eye size={22} />
        </div>
        <p className="text-sm font-medium text-[var(--ink)]">点击左侧文件即可在此预览</p>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
          图片与视频均支持鼠标滚轮缩放和放大后拖拽平移，拖动中间分割线可实时调整左右视图比例。
        </p>
      </div>
    </Centered>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center p-6">{children}</div>
}

function InfoPanel({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const [segments, setSegments] = useState<{ index: number; size: number; messageId: number }[]>([])

  useEffect(() => {
    let cancelled = false
    void request<{ segments: { index: number; size: number; messageId: number }[] }>(
      `/files/${entry.id}/segments`,
    )
      .then((r) => {
        if (!cancelled) setSegments(r.segments)
      })
      .catch(() => {
        if (!cancelled) setSegments([])
      })
    return () => {
      cancelled = true
    }
  }, [entry.id])

  return (
    <aside className="slide-in-right absolute inset-y-0 right-0 z-20 flex w-72 max-w-[85%] flex-col border-l border-[var(--line)] bg-[var(--surface-elevated)] shadow-lg">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
        <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--faint)]">文件信息</h3>
        <IconButton label="收起信息" onClick={onClose} className="!p-1">
          <X size={14} />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <dl className="space-y-2 text-sm">
          <InfoRow label="大小" value={formatBytes(entry.size)} />
          <InfoRow label="类型" value={entry.mime || '未知'} />
          <InfoRow label="修改" value={formatDate(entry.modifiedAt)} />
          <InfoRow label="创建" value={formatDate(entry.createdAt)} />
          <InfoRow label="路径" value={entry.path} />
        </dl>

        {segments.length > 1 && (
          <div className="mt-5">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-[var(--faint)]">
              <Layers size={12} />
              存储分卷 ({segments.length})
            </h3>
            <p className="mb-2 text-xs leading-relaxed text-[var(--muted)]">
              Telegram 单文件上限 2 GB，该文件已拆分为 {segments.length} 条消息存储。播放与下载时自动拼接。
            </p>
            <div className="space-y-1">
              {segments.map((segment) => (
                <div
                  key={segment.index}
                  className="flex items-center justify-between rounded-[var(--radius-control)] bg-[var(--sunk)] px-2.5 py-1.5 text-xs"
                >
                  <span className="font-[family-name:var(--font-mono)] text-[var(--muted)]">
                    #{String(segment.index).padStart(2, '0')}
                  </span>
                  <span className="tabular-nums text-[var(--muted)]">{formatBytes(segment.size)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-[var(--muted)]">{label}</dt>
      <dd className="min-w-0 truncate text-right" title={value}>
        {value}
      </dd>
    </div>
  )
}

function Unsupported({
  entry,
  link,
  onDownload,
}: {
  entry: Entry
  link: PreviewLink
  onDownload?: (entry: Entry) => void
}) {
  const [segments, setSegments] = useState<{ index: number; size: number; messageId: number }[]>([])

  useEffect(() => {
    let cancelled = false
    void request<{ segments: { index: number; size: number; messageId: number }[] }>(
      `/files/${entry.id}/segments`,
    )
      .then((r) => {
        if (!cancelled) setSegments(r.segments)
      })
      .catch(() => {
        if (!cancelled) setSegments([])
      })
    return () => {
      cancelled = true
    }
  }, [entry.id])

  return (
    <Centered>
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[var(--sunk)]">
          <EntryIcon name={entry.name} mime={entry.mime} isDir={false} size={30} />
        </div>
        <p className="mt-4 text-sm font-medium text-[var(--ink)] break-all">{entry.name}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">此文件格式不支持浏览器直接预览</p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            className="btn btn-primary"
            onClick={() => (onDownload ? onDownload(entry) : window.open(link.download, '_blank'))}
          >
            <Download size={15} />
            下载 {formatBytes(entry.size)}
          </button>
        </div>

        <dl className="mt-6 space-y-1.5 border-t border-[var(--line)] pt-4 text-left text-xs">
          <InfoRow label="大小" value={formatBytes(entry.size)} />
          <InfoRow label="类型" value={entry.mime || '未知'} />
          <InfoRow label="修改" value={formatDate(entry.modifiedAt)} />
          <InfoRow label="路径" value={entry.path} />
          {segments.length > 1 && <InfoRow label="分卷数" value={`${segments.length} 卷`} />}
        </dl>
      </div>
    </Centered>
  )
}

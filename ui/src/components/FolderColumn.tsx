import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Download,
  Eye,
  FolderOpen,
  Home,
  Info,
  Layers,
  LayoutGrid,
  List,
  PanelLeftClose,
  Play,
  Trash2,
  Upload,
} from 'lucide-react'
import { api, type Entry, type Listing } from '../lib/api'
import { events } from '../lib/events'
import { formatBytes, formatDate, kindOf, naturalCompare } from '../lib/format'
import { useSelection, useMarquee, type SelectionApi } from '../lib/selection'
import { useLongPress, usePullToRefresh, useSwipe } from '../lib/gestures'
import { useThumbLoader } from '../lib/thumbs'
import { Button, Checkbox, EmptyState, IconButton, Spinner } from './primitives'
import { EntryIcon } from './icons'

export type ViewMode = 'list' | 'grid'
export type SortField = 'name' | 'size' | 'time'
export type SortOrder = 'asc' | 'desc'

type ListDensity = 'full' | 'medium' | 'compact'

const SWIPE_ACTION_WIDTH = 56

export interface FolderColumnProps {
  path: string
  depth: number
  isActive: boolean
  openedChildPath: string | null
  previewEntryId: string | null
  previewOpen: boolean
  showHeader: boolean
  canHide: boolean
  visibleColumnCount: number
  view: ViewMode
  onViewChange: (colPath: string, next: ViewMode) => void
  /** User-configurable minimum tile size (px) for nine-grid thumbnail view. */
  thumbSize: number
  sortField: SortField
  sortOrder: SortOrder
  onSort: (field: SortField) => void
  listingCache: Map<string, Listing>
  onListingLoaded: (colPath: string, listing: Listing, sorted: Entry[]) => void
  onActivate: (colPath: string) => void
  onHide: (colPath: string) => void
  onOpenEntry: (entry: Entry, colPath: string, colEntries: Entry[]) => void
  onPreviewFile: (entry: Entry, colPath: string, colEntries: Entry[]) => void
  onEntryContextMenu: (
    entry: Entry,
    colPath: string,
    targets: Entry[],
    position: { x: number; y: number },
  ) => void
  onEmptyContextMenu: (colPath: string, position: { x: number; y: number }) => void
  onSelectionSnapshot: (colPath: string, api: SelectionApi<Entry>, entries: Entry[]) => void
  onDownload: (entry: Entry) => void
  onDelete: (entry: Entry) => void
  onUploadFiles: (files: FileList, targetPath: string) => void
  onOpenUploadModal: (targetPath: string) => void
  canWrite: boolean
  canDownload: boolean
  canDelete: boolean
  reloadVersion: number
}

/**
 * One directory layer inside the Files workspace.
 *
 * Renders either a full-width directory view or one column in a multi-layer
 * nested cascade. Observes its own width with ResizeObserver so list columns
 * and nine-grid rows/columns adapt in real time as the preview splitter moves
 * or sibling layers hide and expand.
 */
export function FolderColumn({
  path,
  depth,
  isActive,
  openedChildPath,
  previewEntryId,
  previewOpen,
  showHeader,
  canHide,
  visibleColumnCount,
  view,
  onViewChange,
  thumbSize,
  sortField,
  sortOrder,
  onSort,
  listingCache,
  onListingLoaded,
  onActivate,
  onHide,
  onOpenEntry,
  onPreviewFile,
  onEntryContextMenu,
  onEmptyContextMenu,
  onSelectionSnapshot,
  onDownload,
  onDelete,
  onUploadFiles,
  onOpenUploadModal,
  canWrite,
  canDownload,
  canDelete,
  reloadVersion,
}: FolderColumnProps) {
  const cached = listingCache.get(path) ?? null
  const [listing, setListing] = useState<Listing | null>(cached)
  const [loading, setLoading] = useState(!cached)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [listDensity, setListDensity] = useState<ListDensity>('full')

  const scrollRef = useRef<HTMLDivElement>(null)
  const dragCounterRef = useRef(0)

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setError(null)
      try {
        const data = await api.list(path)
        listingCache.set(path, data)
        setListing(data)
        setError(null)
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : String(err))
          setListing(null)
        }
      } finally {
        setLoading(false)
      }
    },
    [path, listingCache],
  )

  useEffect(() => {
    const hit = listingCache.get(path) ?? null
    setListing(hit)
    setLoading(!hit)
    setError(null)
    void load(Boolean(hit))
  }, [path, reloadVersion, load, listingCache])

  useEffect(() => {
    return events.subscribe((event) => {
      if (event.type !== 'tree') return
      const changed = (event.data as { path: string }).path
      if (changed === path || changed === '/' || path.startsWith(changed)) {
        void load(true)
      }
    })
  }, [path, load])

  // Track this column's own width so ListView adapts live when dragging the
  // preview splitter or opening multiple nested layers.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => {
      const next: ListDensity = width >= 540 ? 'full' : width >= 340 ? 'medium' : 'compact'
      setListDensity((prev) => (prev === next ? prev : next))
    }
    update(el.clientWidth)
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const resetDrag = () => {
      dragCounterRef.current = 0
      setDragging(false)
    }
    window.addEventListener('dragend', resetDrag)
    window.addEventListener('drop', resetDrag)
    window.addEventListener('blur', resetDrag)
    return () => {
      window.removeEventListener('dragend', resetDrag)
      window.removeEventListener('drop', resetDrag)
      window.removeEventListener('blur', resetDrag)
    }
  }, [])

  const sortedEntries = useMemo(() => {
    if (!listing?.entries) return []
    return [...listing.entries].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
      let cmp = 0
      if (sortField === 'name') cmp = naturalCompare(a.name, b.name)
      else if (sortField === 'size') cmp = a.size - b.size
      else if (sortField === 'time') cmp = a.modifiedAt - b.modifiedAt
      return sortOrder === 'asc' ? cmp : -cmp
    })
  }, [listing?.entries, sortField, sortOrder])

  useEffect(() => {
    if (listing) onListingLoaded(path, listing, sortedEntries)
  }, [listing, path, sortedEntries, onListingLoaded])

  const keyOf = useCallback((entry: Entry) => entry.path, [])
  const selection = useSelection(sortedEntries, keyOf)

  // Publish selection snapshot when this column is active or its selection updates.
  useEffect(() => {
    if (isActive) onSelectionSnapshot(path, selection, sortedEntries)
  }, [isActive, path, selection, sortedEntries, onSelectionSnapshot])

  const onMarquee = useCallback(
    (keys: string[], additive: boolean) => {
      onActivate(path)
      if (additive) selection.add(keys)
      else selection.set(keys)
    },
    [onActivate, path, selection],
  )
  const { marquee, onPointerDown: onMarqueePointerDown } = useMarquee(scrollRef, onMarquee)
  const { pull, refreshing, threshold } = usePullToRefresh(scrollRef, () => load(false))

  const handleEntryContext = useCallback(
    (entry: Entry, position: { x: number; y: number }) => {
      onActivate(path)
      const targets = selection.isSelected(entry.path) ? selection.selectedItems : [entry]
      if (!selection.isSelected(entry.path)) selection.only(entry.path)
      onEntryContextMenu(entry, path, targets, position)
    },
    [onActivate, onEntryContextMenu, path, selection],
  )

  const handleOpen = useCallback(
    (entry: Entry) => {
      onActivate(path)
      onOpenEntry(entry, path, sortedEntries)
    },
    [onActivate, onOpenEntry, path, sortedEntries],
  )

  const handleSingleSelect = useCallback(
    (entry: Entry, e: React.MouseEvent) => {
      onActivate(path)
      selection.click(entry.path, e)
      // When the right preview pane is already open, a plain click on a file
      // updates the preview immediately for effortless media browsing.
      if (!entry.isDir && previewOpen && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        onPreviewFile(entry, path, sortedEntries)
      }
    },
    [onActivate, onPreviewFile, path, previewOpen, selection, sortedEntries],
  )

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    if (e.dataTransfer.types && !Array.from(e.dataTransfer.types).includes('Files')) return
    dragCounterRef.current += 1
    if (dragCounterRef.current === 1) setDragging(true)
  }
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    if (e.dataTransfer.types && !Array.from(e.dataTransfer.types).includes('Files')) return
    e.dataTransfer.dropEffect = 'copy'
    if (!dragging) setDragging(true)
  }
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    dragCounterRef.current -= 1
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0
      setDragging(false)
    }
  }
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    dragCounterRef.current = 0
    setDragging(false)
    if (e.dataTransfer.files?.length) {
      onActivate(path)
      onUploadFiles(e.dataTransfer.files, path)
    }
  }

  const layerName = path === '/' ? '全部文件' : path.slice(path.lastIndexOf('/') + 1)

  return (
    <section
      aria-label={`目录层 ${layerName}`}
      data-column-path={path}
      onMouseDown={() => {
        if (!isActive) onActivate(path)
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={clsx(
        'relative flex min-h-0 flex-1 flex-col border-r border-[var(--line)] last:border-r-0',
        visibleColumnCount > 1 ? 'min-w-[180px]' : 'min-w-0',
      )}
    >
      {showHeader && (
        <div
          className={clsx(
            'flex shrink-0 items-center gap-1 border-b border-[var(--line)] border-t-2 px-2 py-1.5 transition-colors',
            isActive
              ? 'border-t-[var(--color-clay)] bg-[var(--surface)]'
              : 'border-t-transparent bg-[var(--bg)]/80',
          )}
        >
          <span className="shrink-0 text-[var(--color-clay)]">
            {path === '/' ? <Home size={13} /> : <FolderOpen size={13} />}
          </span>
          <span
            className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--ink)]"
            title={`${path}（第 ${depth + 1} 层 · ${sortedEntries.length} 项）`}
          >
            {layerName}
          </span>
          <span className="hidden shrink-0 rounded-full bg-[var(--sunk)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--faint)] xl:inline">
            {sortedEntries.length}
          </span>
          <div
            className="flex shrink-0 items-center rounded-[6px] border border-[var(--line)] bg-[var(--bg)]/80 p-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                onActivate(path)
                onViewChange(path, 'list')
              }}
              aria-label={`${layerName} 切换为列表视图`}
              title="此层切换为列表视图"
              className={clsx(
                'rounded-[4px] p-1 transition-colors',
                view === 'list'
                  ? 'bg-[var(--sunk)] text-[var(--ink)]'
                  : 'text-[var(--faint)] hover:text-[var(--ink)]',
              )}
            >
              <List size={12} />
            </button>
            <button
              type="button"
              onClick={() => {
                onActivate(path)
                onViewChange(path, 'grid')
              }}
              aria-label={`${layerName} 切换为九宫格缩略图视图`}
              title="此层切换为九宫格缩略图视图"
              className={clsx(
                'rounded-[4px] p-1 transition-colors',
                view === 'grid'
                  ? 'bg-[var(--sunk)] text-[var(--ink)]'
                  : 'text-[var(--faint)] hover:text-[var(--ink)]',
              )}
            >
              <LayoutGrid size={12} />
            </button>
          </div>
          <button
            type="button"
            disabled={!canHide}
            onClick={(e) => {
              e.stopPropagation()
              onHide(path)
            }}
            aria-label={`隐藏 ${layerName}`}
            title={canHide ? `隐藏「${layerName}」到左侧` : '至少保留一个可见层级'}
            className={clsx(
              'inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] p-1 text-[11px] transition-colors',
              canHide
                ? 'cursor-pointer text-[var(--muted)] hover:bg-[var(--sunk)] hover:text-[var(--ink)]'
                : 'cursor-not-allowed text-[var(--faint)] opacity-45',
            )}
          >
            <PanelLeftClose size={13} />
          </button>
        </div>
      )}

      {(pull > 0 || refreshing) && (
        <div
          className="flex shrink-0 items-center justify-center overflow-hidden text-xs text-[var(--muted)]"
          style={{ height: refreshing ? threshold * 0.6 : pull }}
        >
          {refreshing ? <Spinner /> : <span>{pull >= threshold ? '松手刷新' : '下拉刷新'}</span>}
        </div>
      )}

      <div
        ref={scrollRef}
        className={clsx(
          'relative min-h-0 flex-1 overflow-y-auto pb-24 sm:pb-6',
          visibleColumnCount > 1 ? 'px-2.5' : 'px-3 sm:px-5',
        )}
        onPointerDown={onMarqueePointerDown}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement
          if (target.closest('[data-selectable]')) return
          e.preventDefault()
          onActivate(path)
          selection.clear()
          onEmptyContextMenu(path, { x: e.clientX, y: e.clientY })
        }}
      >
        {loading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <EmptyState
            icon={<AlertTriangle size={28} />}
            title="无法打开此目录"
            description={error}
            action={<Button onClick={() => void load(false)}>重试</Button>}
          />
        ) : !listing || sortedEntries.length === 0 ? (
          <EmptyState
            icon={<Layers size={28} />}
            title="目录为空"
            description={
              visibleColumnCount > 1
                ? '拖拽文件至此层或点击上传。'
                : '拖拽文件至此处或点击上传。单文件超过 2 GB 将自动分卷并在列表中完整显示。'
            }
            action={
              canWrite ? (
                <Button variant="primary" icon={<Upload size={15} />} onClick={() => onOpenUploadModal(path)}>
                  上传文件
                </Button>
              ) : undefined
            }
          />
        ) : view === 'list' ? (
          <ListView
            entries={sortedEntries}
            density={listDensity}
            selection={selection}
            openedChildPath={openedChildPath}
            previewEntryId={previewEntryId}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={onSort}
            onSelect={handleSingleSelect}
            onOpen={handleOpen}
            onPreview={(entry) => {
              onActivate(path)
              onPreviewFile(entry, path, sortedEntries)
            }}
            onContextMenu={handleEntryContext}
            onDownload={onDownload}
            onDelete={onDelete}
            canDownload={canDownload}
            canDelete={canDelete}
          />
        ) : (
          <GridView
            entries={sortedEntries}
            selection={selection}
            openedChildPath={openedChildPath}
            previewEntryId={previewEntryId}
            thumbSize={thumbSize}
            onSelect={handleSingleSelect}
            onOpen={handleOpen}
            onPreview={(entry) => {
              onActivate(path)
              onPreviewFile(entry, path, sortedEntries)
            }}
            onContextMenu={handleEntryContext}
          />
        )}

        {marquee.rect && marquee.active && (
          <div
            className="pointer-events-none absolute z-10 rounded-sm border border-[var(--color-clay)] bg-[var(--color-clay)]/10"
            style={{
              left: marquee.rect.left,
              top: marquee.rect.top,
              width: marquee.rect.width,
              height: marquee.rect.height,
            }}
          />
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--bg)]/80 p-3 backdrop-blur-[2px] fade-in">
          <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--color-clay)] bg-[var(--clay-soft)]/20 p-4 text-center">
            <div className="panel px-5 py-4 text-center shadow-lg">
              <Upload size={24} className="mx-auto mb-2 text-[var(--color-clay)]" />
              <p className="display text-sm font-medium">释放以上传至 {path}</p>
              <p className="mt-1 text-[11px] text-[var(--muted)]">支持批量上传，单文件超 2 GB 自动分卷</p>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function useTapGesture() {
  const state = useRef({ type: 'mouse', x: 0, y: 0, moved: false })
  return {
    onPointerDown: (e: React.PointerEvent) => {
      state.current = { type: e.pointerType, x: e.clientX, y: e.clientY, moved: false }
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.abs(e.clientX - state.current.x) > 8 || Math.abs(e.clientY - state.current.y) > 8) {
        state.current.moved = true
      }
    },
    isTap: () =>
      (state.current.type === 'touch' || state.current.type === 'pen') && !state.current.moved,
  }
}

function ListView({
  entries,
  density,
  selection,
  openedChildPath,
  previewEntryId,
  sortField,
  sortOrder,
  onSort,
  onSelect,
  onOpen,
  onPreview,
  onContextMenu,
  onDownload,
  onDelete,
  canDownload,
  canDelete,
}: {
  entries: Entry[]
  density: ListDensity
  selection: SelectionApi<Entry>
  openedChildPath: string | null
  previewEntryId: string | null
  sortField: SortField
  sortOrder: SortOrder
  onSort: (field: SortField) => void
  onSelect: (entry: Entry, e: React.MouseEvent) => void
  onOpen: (entry: Entry) => void
  onPreview: (entry: Entry) => void
  onContextMenu: (entry: Entry, position: { x: number; y: number }) => void
  onDownload: (entry: Entry) => void
  onDelete: (entry: Entry) => void
  canDownload: boolean
  canDelete: boolean
}) {
  const allSelected = entries.length > 0 && selection.size === entries.length

  const gridTemplate =
    density === 'full'
      ? 'grid-cols-[1.75rem_1fr_6.5rem_8.5rem_2.25rem]'
      : density === 'medium'
        ? 'grid-cols-[1.75rem_1fr_5.5rem_2.25rem]'
        : ''

  return (
    <div className="pt-2">
      {density === 'compact' ? (
        <div className="flex items-center gap-2 px-1.5 pb-1">
          <Checkbox
            checked={allSelected}
            indeterminate={selection.size > 0 && !allSelected}
            onChange={(next) => (next ? selection.selectAll() : selection.clear())}
            label={allSelected ? '取消全选' : '全选'}
          />
          <span className="text-[11px] text-[var(--faint)]">
            {selection.size > 0 ? `已选 ${selection.size} / ${entries.length} 项` : `${entries.length} 项`}
          </span>
        </div>
      ) : (
        <div
          className={clsx(
            'grid select-none items-center gap-2.5 px-2.5 pb-1.5 text-[11px] font-medium tracking-wide text-[var(--faint)]',
            gridTemplate,
          )}
        >
          <Checkbox
            checked={allSelected}
            indeterminate={selection.size > 0 && !allSelected}
            onChange={(next) => (next ? selection.selectAll() : selection.clear())}
            label={allSelected ? '取消全选' : '全选'}
          />
          <SortHeader label="名称" field="name" sortField={sortField} sortOrder={sortOrder} onSort={onSort} />
          <SortHeader label="大小" field="size" sortField={sortField} sortOrder={sortOrder} onSort={onSort} align="end" />
          {density === 'full' && (
            <SortHeader label="修改时间" field="time" sortField={sortField} sortOrder={sortOrder} onSort={onSort} />
          )}
          <span />
        </div>
      )}

      <div className="space-y-0.5">
        {entries.map((entry) => (
          <FileRow
            key={entry.path}
            entry={entry}
            density={density}
            gridTemplate={gridTemplate}
            selection={selection}
            isOpenedChild={entry.isDir && entry.path === openedChildPath}
            isPreviewing={!entry.isDir && entry.id === previewEntryId}
            onSelect={onSelect}
            onOpen={onOpen}
            onPreview={onPreview}
            onContextMenu={onContextMenu}
            onDownload={onDownload}
            onDelete={onDelete}
            canDownload={canDownload}
            canDelete={canDelete}
          />
        ))}
      </div>
    </div>
  )
}

function SortHeader({
  label,
  field,
  sortField,
  sortOrder,
  onSort,
  align,
}: {
  label: string
  field: SortField
  sortField: SortField
  sortOrder: SortOrder
  onSort: (field: SortField) => void
  align?: 'end'
}) {
  return (
    <button
      onClick={() => onSort(field)}
      className={clsx(
        'flex cursor-pointer items-center gap-1 transition-colors hover:text-[var(--ink)]',
        align === 'end' ? 'justify-end text-right' : 'text-left',
      )}
    >
      <span>{label}</span>
      {sortField === field &&
        (sortOrder === 'asc' ? (
          <ArrowUp size={12} className="text-[var(--color-clay)]" />
        ) : (
          <ArrowDown size={12} className="text-[var(--color-clay)]" />
        ))}
    </button>
  )
}

function FileRow({
  entry,
  density,
  gridTemplate,
  selection,
  isOpenedChild,
  isPreviewing,
  onSelect,
  onOpen,
  onPreview,
  onContextMenu,
  onDownload,
  onDelete,
  canDownload,
  canDelete,
}: {
  entry: Entry
  density: ListDensity
  gridTemplate: string
  selection: SelectionApi<Entry>
  isOpenedChild: boolean
  isPreviewing: boolean
  onSelect: (entry: Entry, e: React.MouseEvent) => void
  onOpen: (entry: Entry) => void
  onPreview: (entry: Entry) => void
  onContextMenu: (entry: Entry, position: { x: number; y: number }) => void
  onDownload: (entry: Entry) => void
  onDelete: (entry: Entry) => void
  canDownload: boolean
  canDelete: boolean
}) {
  const longPress = useLongPress({
    onLongPress: ({ clientX, clientY }) => onContextMenu(entry, { x: clientX, y: clientY }),
  })
  const actions = (!entry.isDir && canDownload ? 1 : 0) + (canDelete ? 1 : 0)
  const { swipe, close, handlers: swipeHandlers } = useSwipe({
    enabled: actions > 0,
    width: actions * SWIPE_ACTION_WIDTH,
  })

  const selected = selection.isSelected(entry.path)
  const isCursor = selection.cursor === entry.path
  const tap = useTapGesture()

  const pointer = {
    onPointerDown: (e: React.PointerEvent) => {
      tap.onPointerDown(e)
      longPress.onPointerDown(e)
      swipeHandlers.onPointerDown(e)
    },
    onPointerMove: (e: React.PointerEvent) => {
      tap.onPointerMove(e)
      longPress.onPointerMove(e)
      swipeHandlers.onPointerMove(e)
    },
    onPointerUp: (e: React.PointerEvent) => {
      longPress.onPointerUp(e)
      swipeHandlers.onPointerUp()
    },
    onPointerCancel: () => {
      longPress.onPointerCancel()
      swipeHandlers.onPointerCancel()
    },
  }

  const runAction = (action: () => void) => {
    close()
    action()
  }

  return (
    <div className="group/row relative overflow-hidden rounded-[var(--radius-control)]">
      {actions > 0 && swipe.offset !== 0 && (
        <div className="absolute inset-y-0 right-0 flex items-stretch sm:hidden">
          {!entry.isDir && canDownload && (
            <button
              className="flex w-14 items-center justify-center bg-[var(--sunk)] text-[var(--muted)]"
              onClick={() => runAction(() => onDownload(entry))}
              aria-label="下载"
            >
              <Download size={16} />
            </button>
          )}
          {canDelete && (
            <button
              className="flex w-14 items-center justify-center bg-[var(--color-danger)] text-white"
              onClick={() => runAction(() => onDelete(entry))}
              aria-label="删除"
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      )}

      <div
        data-selectable={entry.path}
        data-selected={selected}
        tabIndex={0}
        style={{
          transform: swipe.offset ? `translateX(${swipe.offset}px)` : undefined,
          transition: swipe.offset === 0 ? 'transform 180ms var(--ease-out-soft)' : undefined,
        }}
        className={clsx(
          'row relative cursor-pointer bg-[var(--bg)] !px-2.5 !py-2',
          density === 'compact' ? 'flex items-center gap-2' : clsx('grid items-center gap-2.5', gridTemplate),
          isOpenedChild && !selected && '!bg-[var(--clay-soft)]/70 font-medium',
          isPreviewing && !selected && 'ring-1 ring-inset ring-[var(--color-clay)]/50 bg-[var(--clay-soft)]/35',
          isCursor && !selected && !isPreviewing && 'ring-1 ring-inset ring-[var(--line-strong)]',
        )}
        onClick={(e) => {
          if (swipe.open) {
            close()
            return
          }
          if (longPress.consumedRef.current) return
          if (tap.isTap()) {
            onOpen(entry)
            return
          }
          onSelect(entry, e)
        }}
        onDoubleClick={() => onOpen(entry)}
        onContextMenu={(e) => {
          e.preventDefault()
          onContextMenu(entry, { x: e.clientX, y: e.clientY })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onOpen(entry)
        }}
        {...pointer}
      >
        <Checkbox
          checked={selected}
          onChange={() => selection.toggle(entry.path)}
          label={selected ? `取消选择 ${entry.name}` : `选择 ${entry.name}`}
          className={clsx(
            'transition-opacity sm:opacity-0 sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100',
            selected && 'sm:!opacity-100',
          )}
        />

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <EntryIcon name={entry.name} mime={entry.mime} isDir={entry.isDir} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm" title={entry.name}>
                {entry.name}
              </span>
              <SegmentBadge entry={entry} />
              <BrokenBadge entry={entry} />
            </div>
            {density === 'compact' && (
              <span className="mt-0.5 block truncate text-[11px] text-[var(--faint)]">
                {entry.isDir ? `目录 · ${formatBytes(entry.size)}` : formatBytes(entry.size)}
              </span>
            )}
          </div>
        </div>

        {density !== 'compact' && (
          <span
            className="text-right text-xs tabular-nums text-[var(--muted)]"
            title={entry.isDir ? '目录内文件总大小' : undefined}
          >
            {formatBytes(entry.size)}
          </span>
        )}

        {density === 'full' && (
          <span className="truncate text-xs text-[var(--muted)]">{formatDate(entry.modifiedAt)}</span>
        )}

        <div className="flex shrink-0 items-center justify-end">
          {entry.isDir ? (
            <button
              type="button"
              aria-label={`打开目录 ${entry.name}`}
              title="在右侧打开此目录"
              onClick={(e) => {
                e.stopPropagation()
                onOpen(entry)
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={clsx(
                'rounded p-1 transition-colors hover:bg-[var(--sunk)]',
                isOpenedChild ? 'text-[var(--color-clay)]' : 'text-[var(--faint)] hover:text-[var(--ink)]',
              )}
            >
              <ChevronRight size={15} />
            </button>
          ) : (
            <IconButton
              label={isPreviewing ? '正在预览' : '预览'}
              onClick={(e) => {
                e.stopPropagation()
                onPreview(entry)
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={clsx(
                '!p-1.5 transition-opacity',
                isPreviewing
                  ? '!text-[var(--color-clay)] opacity-100'
                  : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100',
              )}
            >
              {isPreviewing ? <Eye size={14} /> : <Info size={14} />}
            </IconButton>
          )}
        </div>
      </div>
    </div>
  )
}

function GridView({
  entries,
  selection,
  openedChildPath,
  previewEntryId,
  thumbSize,
  onSelect,
  onOpen,
  onPreview,
  onContextMenu,
}: {
  entries: Entry[]
  selection: SelectionApi<Entry>
  openedChildPath: string | null
  previewEntryId: string | null
  thumbSize: number
  onSelect: (entry: Entry, e: React.MouseEvent) => void
  onOpen: (entry: Entry) => void
  onPreview: (entry: Entry) => void
  onContextMenu: (entry: Entry, position: { x: number; y: number }) => void
}) {
  // Using CSS Grid auto-fill with the user's chosen tile size means columns
  // and rows reflow smoothly at native frame rate as either the preview
  // splitter or the thumbnail size slider moves.
  const clamped = Math.max(76, Math.min(300, Math.round(thumbSize)))

  return (
    <div
      className={clsx('grid pt-3', clamped <= 104 ? 'gap-1.5' : 'gap-2.5')}
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${clamped}px, 100%), 1fr))` }}
    >
      {entries.map((entry) => (
        <GridTile
          key={entry.path}
          entry={entry}
          selection={selection}
          isOpenedChild={entry.isDir && entry.path === openedChildPath}
          isPreviewing={!entry.isDir && entry.id === previewEntryId}
          thumbSize={clamped}
          onSelect={onSelect}
          onOpen={onOpen}
          onPreview={onPreview}
          onContextMenu={onContextMenu}
        />
      ))}
    </div>
  )
}

function GridTile({
  entry,
  selection,
  isOpenedChild,
  isPreviewing,
  thumbSize,
  onSelect,
  onOpen,
  onPreview,
  onContextMenu,
}: {
  entry: Entry
  selection: SelectionApi<Entry>
  isOpenedChild: boolean
  isPreviewing: boolean
  thumbSize: number
  onSelect: (entry: Entry, e: React.MouseEvent) => void
  onOpen: (entry: Entry) => void
  onPreview: (entry: Entry) => void
  onContextMenu: (entry: Entry, position: { x: number; y: number }) => void
}) {
  const longPress = useLongPress({
    onLongPress: ({ clientX, clientY }) => onContextMenu(entry, { x: clientX, y: clientY }),
  })
  const tap = useTapGesture()
  const selected = selection.isSelected(entry.path)
  const kind = useMemo(() => (entry.isDir ? null : kindOf(entry.name, entry.mime)), [entry])
  const isImage = kind === 'image' && Boolean(entry.thumbUrl)
  const thumb = useThumbLoader(entry.id, entry.thumbUrl, isImage)
  const dense = thumbSize <= 104
  const iconSize = dense ? 22 : thumbSize >= 190 ? 38 : 30

  const extLabel = useMemo(() => {
    if (entry.isDir) return ''
    const dot = entry.name.lastIndexOf('.')
    if (dot <= 0 || dot === entry.name.length - 1) return ''
    return entry.name.slice(dot + 1, dot + 6).toUpperCase()
  }, [entry.isDir, entry.name])

  return (
    <div
      data-selectable={entry.path}
      data-selected={selected}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if (longPress.consumedRef.current) return
        if (tap.isTap()) {
          onOpen(entry)
          return
        }
        onSelect(entry, e)
      }}
      onDoubleClick={() => onOpen(entry)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(entry)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu(entry, { x: e.clientX, y: e.clientY })
      }}
      onPointerDown={(e) => {
        tap.onPointerDown(e)
        longPress.onPointerDown(e)
      }}
      onPointerMove={(e) => {
        tap.onPointerMove(e)
        longPress.onPointerMove(e)
      }}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
      className={clsx(
        'surface group/tile relative flex cursor-pointer flex-col overflow-hidden text-left transition-colors hover:border-[var(--line-strong)]',
        selected && '!border-[var(--color-clay)] !bg-[var(--clay-soft)]',
        !selected && isOpenedChild && '!border-[var(--color-clay)]/70 !bg-[var(--clay-soft)]/55',
        !selected && isPreviewing && '!border-[var(--color-clay)] ring-1 ring-[var(--color-clay)]/30',
      )}
    >
      {/* Thumbnail / Visual Preview Stage */}
      <div
        ref={thumb.hostRef}
        className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-[var(--sunk)]"
      >
        {isImage && !thumb.failed ? (
          <>
            {!thumb.loaded && (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--sunk)] animate-pulse">
                <EntryIcon name={entry.name} mime={entry.mime} isDir={false} size={24} />
              </div>
            )}
            {thumb.shouldLoad && entry.thumbUrl && (
              <img
                src={entry.thumbUrl}
                alt={entry.name}
                loading="lazy"
                decoding="async"
                draggable={false}
                onLoad={thumb.onLoad}
                onError={thumb.onError}
                className={clsx(
                  'h-full w-full select-none object-cover transition-[opacity,transform] duration-200 group-hover/tile:scale-[1.03]',
                  thumb.loaded ? 'opacity-100' : 'opacity-0',
                )}
              />
            )}
          </>
        ) : kind === 'video' ? (
          <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-800 to-neutral-950 text-white/90">
            <div className="flex size-10 items-center justify-center rounded-full bg-white/15 backdrop-blur-sm transition-transform group-hover/tile:scale-110">
              <Play size={18} className="translate-x-0.5" fill="currentColor" />
            </div>
            {extLabel && (
              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/65 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-medium text-white/90">
                {extLabel}
              </span>
            )}
          </div>
        ) : (
          <div className="relative flex h-full w-full items-center justify-center">
            <EntryIcon name={entry.name} mime={entry.mime} isDir={entry.isDir} size={iconSize} />
            {extLabel && !dense && (
              <span className="absolute bottom-1.5 right-1.5 rounded bg-[var(--surface)]/85 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-[var(--muted)] border border-[var(--line)]">
                {extLabel}
              </span>
            )}
          </div>
        )}

        {/* Active preview badge */}
        {isPreviewing && (
          <span
            title="正在右侧预览"
            className="absolute left-1.5 top-1.5 z-10 inline-flex items-center gap-1 rounded-full bg-[var(--color-clay)] px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
          >
            <Eye size={10} />
          </span>
        )}

        {/* Active opened child folder badge */}
        {isOpenedChild && (
          <span
            title="已在右侧展开"
            className="absolute left-1.5 top-1.5 z-10 inline-flex items-center gap-0.5 rounded-full bg-[var(--color-clay)] px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
          >
            <ChevronRight size={10} />
          </span>
        )}

        {/* Selection checkbox with legible backdrop over thumbnails */}
        <div
          className={clsx(
            'absolute right-1 top-1 z-10 rounded-md bg-[var(--surface)]/85 backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover/tile:opacity-100 sm:group-focus-within/tile:opacity-100',
            selected && 'sm:!opacity-100',
          )}
        >
          <Checkbox
            checked={selected}
            onChange={() => selection.toggle(entry.path)}
            label={selected ? `取消选择 ${entry.name}` : `选择 ${entry.name}`}
          />
        </div>

        {/* Quick hover action in bottom-left: preview file or open folder */}
        {entry.isDir ? (
          <button
            type="button"
            aria-label={`在右侧打开 ${entry.name}`}
            title="在右侧打开"
            onClick={(e) => {
              e.stopPropagation()
              onOpen(entry)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute bottom-1.5 left-1.5 z-10 flex size-6 items-center justify-center rounded-full bg-[var(--surface)]/90 text-[var(--ink)] opacity-0 shadow-sm backdrop-blur transition-opacity hover:bg-[var(--color-clay)] hover:text-white group-hover/tile:opacity-100"
          >
            <ChevronRight size={13} />
          </button>
        ) : (
          <button
            type="button"
            aria-label={`预览 ${entry.name}`}
            title="在右侧预览"
            onClick={(e) => {
              e.stopPropagation()
              onPreview(entry)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute bottom-1.5 left-1.5 z-10 flex size-6 items-center justify-center rounded-full bg-[var(--surface)]/90 text-[var(--ink)] opacity-0 shadow-sm backdrop-blur transition-opacity hover:bg-[var(--color-clay)] hover:text-white group-hover/tile:opacity-100"
          >
            <Eye size={12} />
          </button>
        )}
      </div>

      {/* Caption */}
      <div className={clsx('flex flex-col gap-0.5', dense ? 'px-1.5 py-1' : 'px-2.5 py-2')}>
        <span
          className={clsx(
            'truncate font-medium leading-snug text-[var(--ink)]',
            dense ? 'text-[11px]' : 'text-xs',
          )}
          title={entry.name}
        >
          {entry.name}
        </span>
        <span className={clsx('flex items-center gap-1 text-[var(--faint)]', dense ? 'text-[10px]' : 'text-[11px]')}>
          <span className="truncate">
            {entry.isDir ? (dense ? formatBytes(entry.size) : `目录 · ${formatBytes(entry.size)}`) : formatBytes(entry.size)}
          </span>
          <SegmentBadge entry={entry} />
          <BrokenBadge entry={entry} />
        </span>
      </div>
    </div>
  )
}

function SegmentBadge({ entry }: { entry: Entry }) {
  if (entry.isDir || !entry.segmentCount || entry.segmentCount < 2) return null
  return (
    <span className="chip shrink-0" title={`共 ${entry.segmentCount} 个存储分卷，下载时自动拼接`}>
      <Layers size={10} />
      {entry.segmentCount}
    </span>
  )
}

function BrokenBadge({ entry }: { entry: Entry }) {
  if (entry.status !== 'broken') return null
  return (
    <span
      className="chip shrink-0 !border-[var(--color-danger)]/40 !text-[var(--color-danger)]"
      title="部分存储分卷在 Telegram 中丢失，该文件无法完整读取"
    >
      <AlertTriangle size={10} />
      缺卷
    </span>
  )
}

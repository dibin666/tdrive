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

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => {
      if (width <= 0) return
      const next: ListDensity = width >= 500 ? 'full' : width >= 320 ? 'medium' : 'compact'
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
  const isParentColumn = visibleColumnCount > 1 && !isActive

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
        visibleColumnCount > 1 ? 'min-w-[190px]' : 'min-w-0',
        isParentColumn ? 'bg-[var(--shell)]/60 dark:bg-[var(--surface)]' : 'bg-[var(--surface)]',
      )}
    >
      {showHeader && (
        <div
          className={clsx(
            'relative flex h-10 shrink-0 items-center gap-2 border-b border-[var(--line)] px-3 transition-colors',
            isActive ? 'bg-[var(--surface)] text-[var(--ink)]' : 'text-[var(--muted)]',
          )}
        >
          {isActive && (
            <span className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[var(--primary)]" />
          )}
          <span className={clsx('shrink-0', isActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]')}>
            {path === '/' ? <Home size={14} /> : <FolderOpen size={14} />}
          </span>
          <span
            className={clsx('min-w-0 flex-1 truncate text-xs', isActive && 'font-medium')}
            title={`${path}（第 ${depth + 1} 层 · ${sortedEntries.length} 项）`}
          >
            {layerName}
          </span>
          <span
            className={clsx(
              'hidden shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums xl:inline',
              isActive
                ? 'bg-[var(--selected-soft)] text-[var(--primary)]'
                : 'bg-[var(--sunk)] text-[var(--faint)]',
            )}
          >
            {sortedEntries.length} 项
          </span>
          <div
            className="flex shrink-0 items-center overflow-hidden rounded-full border border-[var(--line-strong)]"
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
                'cursor-pointer p-1 px-1.5 transition-colors',
                view === 'list'
                  ? 'bg-[var(--nav-active)] text-[var(--on-nav-active)]'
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
                'cursor-pointer border-l border-[var(--line-strong)] p-1 px-1.5 transition-colors',
                view === 'grid'
                  ? 'bg-[var(--nav-active)] text-[var(--on-nav-active)]'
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
            aria-label={`收起 ${layerName}`}
            title={canHide ? `收起「${layerName}」` : '至少保留一个可见层级'}
            className={clsx(
              'inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors',
              canHide
                ? 'cursor-pointer text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                : 'cursor-not-allowed text-[var(--faint)] opacity-40',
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
          'relative min-h-0 flex-1 overflow-y-auto pb-24 sm:pb-16',
          view === 'grid' ? (visibleColumnCount > 1 ? 'px-3' : 'px-4 sm:px-5') : '',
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
            icon={<AlertTriangle size={26} />}
            title="无法打开此目录"
            description={error}
            action={<Button onClick={() => void load(false)}>重试</Button>}
          />
        ) : !listing || sortedEntries.length === 0 ? (
          <EmptyState
            icon={<Layers size={26} />}
            title="目录为空"
            description={
              visibleColumnCount > 1
                ? '拖拽文件至此层或点击上传。'
                : '拖拽文件至此处或点击上传，单文件超过 2 GB 将自动分卷存储。'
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
            className="pointer-events-none absolute z-10 rounded border border-[var(--primary)] bg-[var(--primary)]/12"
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
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--surface)]/85 p-3 backdrop-blur-[2px] fade-in">
          <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--primary)] bg-[var(--selected-soft)]/50 p-4 text-center">
            <div className="dialog-panel px-6 py-5 text-center">
              <div className="mx-auto mb-2.5 flex size-11 items-center justify-center rounded-full bg-[var(--nav-active)] text-[var(--on-nav-active)]">
                <Upload size={20} />
              </div>
              <p className="text-sm font-medium text-[var(--ink)]">释放以上传至 {path}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">支持批量上传，单文件超 2 GB 自动分卷</p>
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
      ? 'grid-cols-[1.75rem_1fr_5.75rem_6.5rem_2.25rem]'
      : density === 'medium'
        ? 'grid-cols-[1.75rem_1fr_5.25rem_2.25rem]'
        : ''

  return (
    <div>
      {density === 'compact' ? (
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-1.5">
          <Checkbox
            checked={allSelected}
            indeterminate={selection.size > 0 && !allSelected}
            onChange={(next) => (next ? selection.selectAll() : selection.clear())}
            label={allSelected ? '取消全选' : '全选'}
          />
          <span className="text-xs text-[var(--faint)]">
            {selection.size > 0 ? `已选 ${selection.size} / ${entries.length} 项` : `${entries.length} 项`}
          </span>
        </div>
      ) : (
        <div
          className={clsx(
            'sticky top-0 z-10 grid h-9 select-none items-center gap-2.5 border-b border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--faint)]',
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

      <div>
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
  const active = sortField === field
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={clsx(
        'flex cursor-pointer items-center gap-1 transition-colors hover:text-[var(--ink)]',
        align === 'end' ? 'justify-end text-right' : 'text-left',
        active && 'text-[var(--ink)]',
      )}
    >
      <span>{label}</span>
      {active &&
        (sortOrder === 'asc' ? (
          <ArrowUp size={13} className="text-[var(--primary)]" />
        ) : (
          <ArrowDown size={13} className="text-[var(--primary)]" />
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
    <div className="group/row relative overflow-hidden border-b border-[var(--line)]/65 last:border-b-0">
      {actions > 0 && swipe.offset !== 0 && (
        <div className="absolute inset-y-0 right-0 flex items-stretch sm:hidden">
          {!entry.isDir && canDownload && (
            <button
              type="button"
              className="flex w-14 items-center justify-center bg-[var(--sunk-high)] text-[var(--ink)]"
              onClick={() => runAction(() => onDownload(entry))}
              aria-label="下载"
            >
              <Download size={16} />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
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
          transition: swipe.offset === 0 ? 'transform 180ms var(--ease-standard)' : undefined,
        }}
        className={clsx(
          'relative min-h-[44px] cursor-pointer px-3.5 py-2 transition-colors select-none outline-none',
          density === 'compact' ? 'flex items-center gap-2.5' : clsx('grid items-center gap-2.5', gridTemplate),
          selected
            ? 'bg-[var(--selected)]'
            : isOpenedChild
              ? 'bg-[var(--selected-soft)] font-medium text-[var(--primary)]'
              : isPreviewing
                ? 'bg-[var(--selected)]'
                : 'hover:bg-[var(--sunk)]',
          isCursor && !selected && !isPreviewing && 'ring-1 ring-inset ring-[var(--primary)]/45',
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

        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <EntryIcon name={entry.name} mime={entry.mime} isDir={entry.isDir} active={isOpenedChild} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={clsx(
                  'truncate text-[13.5px]',
                  (entry.isDir || isPreviewing) && 'font-medium',
                )}
                title={entry.name}
              >
                {entry.name}
              </span>
              <SegmentBadge entry={entry} />
              <BrokenBadge entry={entry} />
            </div>
            {density === 'compact' && (
              <span className="mt-0.5 block truncate text-[11.5px] tabular-nums text-[var(--faint)]">
                {entry.isDir ? `目录 · ${formatBytes(entry.size)}` : formatBytes(entry.size)}
              </span>
            )}
          </div>
        </div>

        {density !== 'compact' && (
          <span
            className={clsx(
              'text-right text-xs tabular-nums',
              selected || isPreviewing ? 'text-[var(--ink)]' : 'text-[var(--muted)]',
            )}
            title={entry.isDir ? '目录内文件总大小' : undefined}
          >
            {formatBytes(entry.size)}
          </span>
        )}

        {density === 'full' && (
          <span
            className={clsx(
              'truncate text-xs tabular-nums',
              selected || isPreviewing ? 'text-[var(--ink)]' : 'text-[var(--muted)]',
            )}
          >
            {formatDate(entry.modifiedAt)}
          </span>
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
                'flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--hover)]',
                isOpenedChild ? 'text-[var(--primary)]' : 'text-[var(--faint)] hover:text-[var(--ink)]',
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
                '!size-7 transition-opacity',
                isPreviewing
                  ? '!text-[var(--primary)] opacity-100'
                  : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100',
              )}
            >
              {isPreviewing ? <Eye size={15} /> : <Info size={15} />}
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
  const clamped = Math.max(92, Math.min(300, Math.round(thumbSize)))

  return (
    <div
      className={clsx('grid pt-4', clamped <= 116 ? 'gap-2' : 'gap-3.5')}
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
  const dense = thumbSize <= 116
  const iconSize = dense ? 26 : thumbSize >= 200 ? 42 : 34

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
        'group/tile relative flex min-w-0 cursor-pointer flex-col gap-2 rounded-[14px] border p-2.5 text-left transition-colors select-none outline-none',
        selected
          ? 'border-[var(--primary)] bg-[var(--selected)]'
          : isOpenedChild || isPreviewing
            ? 'border-[var(--primary)]/60 bg-[var(--selected-soft)]'
            : 'border-transparent bg-[var(--sunk)] hover:bg-[var(--sunk-high)]',
      )}
    >
      {/* Google Drive Card Top Header: File Icon + Name + Checkbox */}
      <div className="flex min-w-0 items-center gap-2">
        <EntryIcon name={entry.name} mime={entry.mime} isDir={entry.isDir} size={17} active={isOpenedChild} />
        <span
          className={clsx(
            'min-w-0 flex-1 truncate font-medium text-[var(--ink)]',
            dense ? 'text-[11.5px]' : 'text-[13px]',
          )}
          title={entry.name}
        >
          {entry.name}
        </span>
        <div
          className={clsx(
            'shrink-0 transition-opacity sm:opacity-0 sm:group-hover/tile:opacity-100 sm:group-focus-within/tile:opacity-100',
            selected && 'sm:!opacity-100',
          )}
        >
          <Checkbox
            checked={selected}
            onChange={() => selection.toggle(entry.path)}
            label={selected ? `取消选择 ${entry.name}` : `选择 ${entry.name}`}
            className="!size-5"
          />
        </div>
      </div>

      {/* Rounded Inner Thumbnail Preview Stage */}
      <div
        ref={thumb.hostRef}
        className="relative flex aspect-[16/11] w-full items-center justify-center overflow-hidden rounded-[10px] bg-[var(--surface)] dark:bg-[#242629]"
      >
        {isImage && !thumb.failed ? (
          <>
            {!thumb.loaded && (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--sunk-high)] animate-pulse">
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
          <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1b2838] to-[#0e141c] text-white">
            <div className="flex size-10 items-center justify-center rounded-full border border-white/20 bg-black/60 transition-transform group-hover/tile:scale-105">
              <Play size={16} className="translate-x-0.5" fill="currentColor" />
            </div>
            {extLabel && (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-medium text-white/90">
                {extLabel}
              </span>
            )}
          </div>
        ) : (
          <div className="relative flex h-full w-full items-center justify-center">
            <EntryIcon name={entry.name} mime={entry.mime} isDir={entry.isDir} size={iconSize} active={isOpenedChild} />
            {extLabel && !dense && (
              <span className="absolute bottom-2 right-2 rounded-md bg-[var(--sunk-high)] px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-medium text-[var(--muted)]">
                {extLabel}
              </span>
            )}
          </div>
        )}

        {(isPreviewing || isOpenedChild) && (
          <span
            title={isPreviewing ? '正在右侧预览' : '已在右侧展开'}
            className="absolute left-2 top-2 z-10 inline-flex items-center rounded-full bg-[var(--primary)] p-1 text-[var(--on-primary)] shadow-sm"
          >
            {isPreviewing ? <Eye size={11} /> : <ChevronRight size={11} />}
          </span>
        )}

        {/* Quick hover preview/open button */}
        <button
          type="button"
          aria-label={entry.isDir ? `在右侧打开 ${entry.name}` : `预览 ${entry.name}`}
          title={entry.isDir ? '在右侧打开' : '在右侧预览'}
          onClick={(e) => {
            e.stopPropagation()
            if (entry.isDir) onOpen(entry)
            else onPreview(entry)
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="absolute bottom-2 left-2 z-10 flex size-7 cursor-pointer items-center justify-center rounded-full bg-[var(--surface-elevated)]/92 text-[var(--ink)] opacity-0 shadow-sm backdrop-blur transition-all hover:bg-[var(--primary)] hover:text-[var(--on-primary)] group-hover/tile:opacity-100"
        >
          {entry.isDir ? <ChevronRight size={14} /> : <Eye size={13} />}
        </button>
      </div>

      {/* Bottom Metadata Row */}
      <div className="flex items-center justify-between gap-1.5 text-[11.5px] tabular-nums text-[var(--faint)]">
        <span className="truncate">
          {entry.isDir ? (dense ? formatBytes(entry.size) : `目录 · ${formatBytes(entry.size)}`) : formatBytes(entry.size)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <SegmentBadge entry={entry} />
          <BrokenBadge entry={entry} />
          {(!entry.segmentCount || entry.segmentCount < 2) && entry.status !== 'broken' && !dense && (
            <span>{formatDate(entry.modifiedAt)}</span>
          )}
        </div>
      </div>
    </div>
  )
}

function SegmentBadge({ entry }: { entry: Entry }) {
  if (entry.isDir || !entry.segmentCount || entry.segmentCount < 2) return null
  return (
    <span
      className="chip shrink-0 !bg-[var(--selected-soft)] !text-[var(--primary)]"
      title={`共 ${entry.segmentCount} 个存储分卷，下载时自动拼接`}
    >
      <Layers size={10} />
      {entry.segmentCount} 卷
    </span>
  )
}

function BrokenBadge({ entry }: { entry: Entry }) {
  if (entry.status !== 'broken') return null
  return (
    <span
      className="chip shrink-0 !bg-[var(--danger-soft)] !text-[var(--color-danger)]"
      title="部分存储分卷在 Telegram 中丢失，该文件无法完整读取"
    >
      <AlertTriangle size={10} />
      缺卷
    </span>
  )
}

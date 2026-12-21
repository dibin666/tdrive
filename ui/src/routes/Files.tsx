import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  ClipboardCopy,
  CloudDownload,
  Columns3,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Home,
  Info,
  LayoutGrid,
  Link2,
  List,
  Minus,
  PanelLeftOpen,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Rows3,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  api,
  can,
  type Crumb,
  type Entry,
  type Listing,
  type LocalEntry,
  type LocalListing,
} from '../lib/api'
import { useApp } from '../app/context'
import { COPY_FAILED, copyText } from '../lib/clipboard'
import { formatBytes, isPreviewable, kindOf } from '../lib/format'
import { uploads } from '../lib/uploads'
import { downloads } from '../lib/downloads'
import type { SelectionApi } from '../lib/selection'
import { useEdgeSwipe } from '../lib/gestures'
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  Input,
  Modal,
  Spinner,
  toast,
} from '../components/primitives'
import { EntryIcon } from '../components/icons'
import { MovePicker } from '../components/MovePicker'
import { BatchRename } from '../components/BatchRename'
import { DownloadDialog } from '../components/DownloadDialog'
import { PreviewPane } from '../components/preview/PreviewModal'
import { ContextMenu, useContextMenu, type MenuItem } from '../components/ContextMenu'
import {
  FolderColumn,
  type SortField,
  type SortOrder,
  type ViewMode,
} from '../components/FolderColumn'

const MIN_FILES_PX = 260
const MIN_PREVIEW_PX = 300
const DEFAULT_PREVIEW_RATIO = 0.46
/** Comfortable width per visible nested column before upper layers auto-tuck
 *  into the left hidden rail. */
const MIN_COMFORTABLE_COL_PX = 210
const HIDDEN_RAIL_PX = 44
const THUMB_MIN_PX = 80
const THUMB_MAX_PX = 280
const THUMB_DEFAULT_PX = 136
const VIEW_BY_PATH_KEY = 'tdrive.viewByPath'
const THUMB_SIZE_KEY = 'tdrive.thumbSize'
const MAX_SAVED_VIEW_PATHS = 200

function loadViewByPath(): Record<string, ViewMode> {
  try {
    const raw = localStorage.getItem(VIEW_BY_PATH_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, ViewMode> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'list' || v === 'grid') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function saveViewByPath(map: Record<string, ViewMode>) {
  try {
    const keys = Object.keys(map)
    const trimmed =
      keys.length > MAX_SAVED_VIEW_PATHS
        ? Object.fromEntries(keys.slice(-MAX_SAVED_VIEW_PATHS).map((k) => [k, map[k]]))
        : map
    localStorage.setItem(VIEW_BY_PATH_KEY, JSON.stringify(trimmed))
  } catch {
    /* private browsing or quota */
  }
}

function buildChainPaths(target: string): string[] {
  const clean = target === '/' ? '/' : target.replace(/\/+$/, '') || '/'
  if (clean === '/') return ['/']
  const parts = clean.split('/').filter(Boolean)
  const out = ['/']
  let acc = ''
  for (const part of parts) {
    acc += `/${part}`
    out.push(acc)
  }
  return out
}

function buildBreadcrumbs(target: string): Crumb[] {
  const paths = buildChainPaths(target)
  return paths.map((p) => ({
    path: p,
    name: p === '/' ? '' : p.slice(p.lastIndexOf('/') + 1),
  }))
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : true,
  )
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    setMatches(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
}

export function Files({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  const { status, user } = useApp()
  const isWide = useMediaQuery('(min-width: 768px)')

  // Each folder/page keeps its own independent list vs nine-grid view mode,
  // defaulting to list until toggled for that specific path.
  const [viewByPath, setViewByPath] = useState<Record<string, ViewMode>>(loadViewByPath)
  const [thumbSize, setThumbSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem(THUMB_SIZE_KEY))
    return Number.isFinite(saved) && saved >= THUMB_MIN_PX && saved <= THUMB_MAX_PX
      ? saved
      : THUMB_DEFAULT_PX
  })
  const [sortField, setSortField] = useState<SortField>(
    () => (localStorage.getItem('tdrive.sortField') as SortField) || 'name',
  )
  const [sortOrder, setSortOrder] = useState<SortOrder>(
    () => (localStorage.getItem('tdrive.sortOrder') as SortOrder) || 'asc',
  )
  const [nestedEnabled, setNestedEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('tdrive.nestedColumns')
    return saved === null ? true : saved === 'true'
  })

  // Nested column stack state derived from the route path, plus per-layer hide state.
  const chainPaths = useMemo(() => buildChainPaths(path), [path])
  const isNestedActive = isWide && nestedEnabled
  const [hiddenPaths, setHiddenPaths] = useState<string[]>([])
  const [activeColumnPath, setActiveColumnPath] = useState<string>(path)
  const [reloadVersion, setReloadVersion] = useState(0)

  // Shared listing cache so hiding/unhiding a layer restores instantaneously.
  const listingCacheRef = useRef<Map<string, Listing>>(new Map())
  const [columnEntries, setColumnEntries] = useState<Record<string, Entry[]>>({})

  // Active column selection snapshot for SelectionBar and keyboard shortcuts.
  const [activeSelection, setActiveSelection] = useState<{
    colPath: string
    api: SelectionApi<Entry>
    entries: Entry[]
  } | null>(null)

  // Right-side split preview pane state (independent of folder nesting).
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewEntry, setPreviewEntry] = useState<Entry | null>(null)
  const [previewSourcePath, setPreviewSourcePath] = useState<string | null>(null)
  const [previewMaximized, setPreviewMaximized] = useState(false)
  const [previewRatio, setPreviewRatio] = useState<number>(() => {
    const saved = Number(localStorage.getItem('tdrive.previewRatio'))
    return Number.isFinite(saved) && saved >= 0.22 && saved <= 0.78 ? saved : DEFAULT_PREVIEW_RATIO
  })
  const [resizingSplit, setResizingSplit] = useState(false)
  const [containerWidth, setContainerWidth] = useState(0)
  const [leftPaneWidth, setLeftPaneWidth] = useState(0)

  const workspaceRef = useRef<HTMLDivElement>(null)
  const leftPaneRef = useRef<HTMLDivElement>(null)
  const columnsScrollRef = useRef<HTMLDivElement>(null)
  const prevChainLenRef = useRef(chainPaths.length)

  // Modals / dialogs scoped to a target directory path.
  const [modalPath, setModalPath] = useState<string>(path)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [renaming, setRenaming] = useState<Entry | null>(null)
  const [batchRenaming, setBatchRenaming] = useState<Entry[] | null>(null)
  const [downloadTarget, setDownloadTarget] = useState<Entry | null>(null)
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [moving, setMoving] = useState<string[] | null>(null)

  const { menu, openMenu, closeMenu } = useContextMenu()

  // Keep active column aligned when navigating to a new route path, and prune
  // hidden layers that are no longer part of the current hierarchy.
  useEffect(() => {
    setActiveColumnPath(path)
    setHiddenPaths((prev) => {
      const inChain = prev.filter((p) => chainPaths.includes(p))
      // Navigating directly to a previously hidden layer makes it visible again.
      const withoutTarget = inChain.filter((p) => p !== path)
      if (withoutTarget.length === prev.length && withoutTarget.every((p, i) => p === prev[i])) {
        return prev
      }
      return withoutTarget
    })
  }, [path, chainPaths])

  // Auto-scroll horizontally to bring newly opened nested layers into view.
  useEffect(() => {
    if (isNestedActive && chainPaths.length > prevChainLenRef.current) {
      requestAnimationFrame(() => {
        const el = columnsScrollRef.current
        if (el) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
      })
    }
    prevChainLenRef.current = chainPaths.length
  }, [chainPaths.length, isNestedActive])

  // Track total workspace width for clamping the draggable split divider.
  useEffect(() => {
    const el = workspaceRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    setContainerWidth(el.clientWidth)
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setContainerWidth(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Observe the outer left files pane width (including any hidden rail) so
  // auto-collapsing upper layers on narrow space never causes layout oscillation.
  useEffect(() => {
    const el = leftPaneRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    setLeftPaneWidth(el.clientWidth)
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setLeftPaneWidth(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Effective visible vs hidden layers in the current folder chain.
  // Combines user-hidden layers with automatic space-saving tucking: when the
  // left files area is too narrow for all open layers, upper/outer layers move
  // automatically into the left hidden rail and re-emerge as space widens.
  const effectiveLayers = useMemo(() => {
    if (!isNestedActive) {
      return {
        visible: [path],
        hidden: [] as string[],
        autoHiddenSet: new Set<string>(),
        manualHiddenCount: 0,
      }
    }
    const manualSet = new Set(hiddenPaths.filter((p) => chainPaths.includes(p)))
    let candidates = chainPaths.filter((p) => !manualSet.has(p))
    if (candidates.length === 0) {
      const fallback = chainPaths[chainPaths.length - 1] ?? '/'
      manualSet.delete(fallback)
      candidates = [fallback]
    }

    const autoHiddenSet = new Set<string>()
    let visible = candidates

    if (leftPaneWidth > 0 && candidates.length > 1) {
      const usableNow = leftPaneWidth - (manualSet.size > 0 ? HIDDEN_RAIL_PX : 0)
      if (candidates.length * MIN_COMFORTABLE_COL_PX > usableNow) {
        const maxFit = Math.max(1, Math.floor((leftPaneWidth - HIDDEN_RAIL_PX) / MIN_COMFORTABLE_COL_PX))
        if (candidates.length > maxFit) {
          // Default to keeping the rightmost (deepest) layers visible and
          // tucking upper ancestor folders into the left rail; if the user
          // explicitly focused an earlier layer, keep a window containing it.
          let start = candidates.length - maxFit
          const activeIdx = candidates.indexOf(activeColumnPath)
          if (activeIdx >= 0 && activeIdx < start) {
            start = activeIdx
          }
          visible = candidates.slice(start, start + maxFit)
          const visibleSet = new Set(visible)
          for (const col of candidates) {
            if (!visibleSet.has(col)) autoHiddenSet.add(col)
          }
        }
      }
    }

    const visibleSet = new Set(visible)
    const hidden = chainPaths.filter((p) => !visibleSet.has(p))
    return {
      visible,
      hidden,
      autoHiddenSet,
      manualHiddenCount: manualSet.size,
    }
  }, [isNestedActive, chainPaths, hiddenPaths, leftPaneWidth, activeColumnPath, path])

  const hideLayer = useCallback(
    (colPath: string) => {
      if (effectiveLayers.visible.length <= 1) return
      setHiddenPaths((prev) => (prev.includes(colPath) ? prev : [...prev, colPath]))
      if (activeColumnPath === colPath) {
        const remaining = effectiveLayers.visible.filter((p) => p !== colPath)
        const nextActive = remaining[remaining.length - 1]
        if (nextActive) setActiveColumnPath(nextActive)
      }
    },
    [activeColumnPath, effectiveLayers.visible],
  )

  const unhideLayer = useCallback((colPath: string) => {
    setHiddenPaths((prev) => prev.filter((p) => p !== colPath))
    setActiveColumnPath(colPath)
  }, [])

  const unhideAllLayers = useCallback(() => {
    setHiddenPaths([])
  }, [])

  const handleListingLoaded = useCallback((colPath: string, _listing: Listing, sorted: Entry[]) => {
    setColumnEntries((prev) => {
      if (prev[colPath] === sorted) return prev
      return { ...prev, [colPath]: sorted }
    })
  }, [])

  const handleSelectionSnapshot = useCallback(
    (colPath: string, selectionApi: SelectionApi<Entry>, entries: Entry[]) => {
      setActiveSelection((prev) => {
        if (
          prev &&
          prev.colPath === colPath &&
          prev.api.selected === selectionApi.selected &&
          prev.api.cursor === selectionApi.cursor &&
          prev.entries === entries
        ) {
          return prev
        }
        return { colPath, api: selectionApi, entries }
      })
    },
    [],
  )

  // Keep the previewed entry fresh if its directory reloads (rename/delete).
  const previewSiblingList = useMemo(() => {
    if (!previewSourcePath) return []
    const all = columnEntries[previewSourcePath] ?? []
    return all.filter((e) => !e.isDir && isPreviewable(kindOf(e.name, e.mime)))
  }, [columnEntries, previewSourcePath])

  useEffect(() => {
    if (!previewEntry || !previewSourcePath) return
    const all = columnEntries[previewSourcePath]
    if (!all) return
    const updated = all.find((e) => e.id === previewEntry.id)
    if (updated) {
      if (updated.name !== previewEntry.name || updated.path !== previewEntry.path) {
        setPreviewEntry(updated)
      }
    } else {
      // File was deleted or moved away from its source folder.
      setPreviewEntry(null)
    }
  }, [columnEntries, previewEntry, previewSourcePath])

  const canRead = can(user, 'read')
  const canWrite = can(user, 'upload')
  const canDelete = can(user, 'delete')
  const canRename = can(user, 'rename')
  const canMove = can(user, 'move')
  const canMkdir = can(user, 'mkdir')
  const canDownload = can(user, 'download')
  const canShare = can(user, 'share')
  const canRemote = can(user, 'remoteFetch')

  const refreshAll = useCallback(() => {
    setReloadVersion((v) => v + 1)
  }, [])

  const openPreview = useCallback((entry: Entry, colPath: string) => {
    setPreviewEntry(entry)
    setPreviewSourcePath(colPath)
    setPreviewOpen(true)
  }, [])

  const openEntry = useCallback(
    (entry: Entry, colPath: string) => {
      if (entry.isDir) {
        // Opening a folder navigates to its path, adding/updating the right
        // nested column without disturbing any active preview on the right.
        onNavigate(`/files${entry.path}`)
        return
      }
      openPreview(entry, colPath)
    },
    [onNavigate, openPreview],
  )

  const startUpload = useCallback(
    async (files: FileList | File[], targetPath: string) => {
      const list = Array.from(files)
      if (list.length === 0) return

      toast(
        list.length === 1
          ? `已将 "${list[0].name}" 加入上传队列`
          : `已将 ${list.length} 个文件加入上传队列`,
        'info',
      )

      await Promise.all(
        list.map(async (file) => {
          try {
            await uploads.upload(file, targetPath, () => {
              toast(`"${file.name}" 上传完成`, 'success')
              refreshAll()
            })
          } catch (err) {
            toast(
              `${file.name} 上传失败：${err instanceof Error ? err.message : String(err)}`,
              'error',
            )
          }
        }),
      )
    },
    [refreshAll],
  )

  const remove = useCallback(
    async (targets: Entry[]) => {
      if (targets.length === 0) return
      const names = targets.length === 1 ? `"${targets[0].name}"` : `这 ${targets.length} 项`
      if (!confirm(`确定删除${names}？Telegram 对应消息将一并删除，无法恢复。`)) return
      try {
        await api.remove(targets.map((t) => t.path))
        toast(`已删除 ${targets.length} 项`, 'success')
        if (previewEntry && targets.some((t) => t.path === previewEntry.path)) {
          setPreviewEntry(null)
        }
        activeSelection?.api.clear()
        // If a currently open ancestor folder was deleted, navigate safely to its parent.
        const deletedOpenDir = targets.find((t) => t.isDir && (path === t.path || path.startsWith(t.path + '/')))
        if (deletedOpenDir) {
          const parent = deletedOpenDir.path.slice(0, deletedOpenDir.path.lastIndexOf('/')) || '/'
          onNavigate(`/files${parent === '/' ? '' : parent}`)
        }
        refreshAll()
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error')
      }
    },
    [activeSelection, onNavigate, path, previewEntry, refreshAll],
  )

  const copyPaths = useCallback(async (targets: Entry[]) => {
    const ok = await copyText(targets.map((t) => t.path).join('\n'))
    if (!ok) {
      toast(COPY_FAILED, 'error')
      return
    }
    toast(targets.length === 1 ? '路径已复制' : `已复制 ${targets.length} 条路径`, 'success')
  }, [])

  const copyLink = useCallback(async (entry: Entry) => {
    try {
      const link = await api.share(entry.id, {})
      const ok = await copyText(link.file.url)
      toast(ok ? '直链已复制到剪贴板' : `直链已生成：${link.file.url}`, ok ? 'success' : 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }, [])

  const quickDownload = useCallback(async (entry: Entry) => {
    if ((entry.segmentCount ?? 1) <= 1 && entry.size < 512 * 1024 * 1024) {
      try {
        await downloads.start({
          fileId: entry.id,
          name: entry.name,
          size: entry.size,
          mode: 'direct',
        })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    setDownloadTarget(entry)
  }, [])

  const openModalFor = useCallback((targetPath: string, kind: 'upload' | 'mkdir' | 'remote') => {
    setModalPath(targetPath)
    if (kind === 'upload') setUploadOpen(true)
    else if (kind === 'mkdir') setNewFolderOpen(true)
    else setRemoteOpen(true)
  }, [])

  const buildMenu = useCallback(
    (targets: Entry[], colPath: string): MenuItem[] => {
      if (targets.length === 0) {
        return [
          {
            id: 'upload',
            label: '上传文件',
            icon: <Upload size={14} />,
            onSelect: () => openModalFor(colPath, 'upload'),
            hidden: !canWrite,
          },
          {
            id: 'new-folder',
            label: '新建目录',
            icon: <FolderPlus size={14} />,
            onSelect: () => openModalFor(colPath, 'mkdir'),
            hidden: !canMkdir,
          },
          {
            id: 'remote',
            label: '离线下载',
            icon: <CloudDownload size={14} />,
            onSelect: () => openModalFor(colPath, 'remote'),
            hidden: !canRemote,
          },
          {
            id: 'refresh',
            label: '刷新',
            icon: <RefreshCw size={14} />,
            hint: 'F5',
            separated: true,
            onSelect: refreshAll,
          },
          {
            id: 'select-all',
            label: '全选',
            icon: <Check size={14} />,
            hint: 'Ctrl+A',
            onSelect: () => activeSelection?.colPath === colPath && activeSelection.api.selectAll(),
          },
        ]
      }

      const single = targets.length === 1 ? targets[0] : null
      const files = targets.filter((t) => !t.isDir)

      return [
        {
          id: 'open',
          label: single?.isDir ? '在右侧打开' : '预览',
          icon: single?.isDir ? <FolderOpen size={14} /> : <Eye size={14} />,
          hint: 'Enter',
          onSelect: () => single && openEntry(single, colPath),
          hidden: !single || !canRead,
        },
        {
          id: 'download',
          label: files.length > 1 ? `下载 ${files.length} 个文件` : '下载…',
          icon: <Download size={14} />,
          onSelect: () => {
            if (files.length === 1) void quickDownload(files[0])
            else files.forEach((file) => void quickDownload(file))
          },
          hidden: files.length === 0 || !canDownload,
        },
        {
          id: 'copy-link',
          label: '复制直链',
          icon: <Link2 size={14} />,
          onSelect: () => single && void copyLink(single),
          hidden: !single || single.isDir || !canShare,
        },
        {
          id: 'rename',
          label: '重命名',
          icon: <Pencil size={14} />,
          hint: 'F2',
          separated: true,
          onSelect: () => single && setRenaming(single),
          hidden: !single || !canRename,
        },
        {
          id: 'batch-rename',
          label: `批量重命名 ${targets.length} 项`,
          icon: <Rows3 size={14} />,
          onSelect: () => setBatchRenaming(targets),
          hidden: targets.length < 2 || !canRename,
        },
        {
          id: 'move',
          label: '移动到…',
          icon: <FolderInput size={14} />,
          onSelect: () => setMoving(targets.map((t) => t.path)),
          hidden: !canMove,
        },
        {
          id: 'copy-path',
          label: '复制路径',
          icon: <ClipboardCopy size={14} />,
          onSelect: () => void copyPaths(targets),
        },
        {
          id: 'info',
          label: '详细信息',
          icon: <Info size={14} />,
          onSelect: () => single && openPreview(single, colPath),
          hidden: !single || single.isDir,
        },
        {
          id: 'delete',
          label: targets.length > 1 ? `删除 ${targets.length} 项` : '删除',
          icon: <Trash2 size={14} />,
          hint: 'Del',
          separated: true,
          danger: true,
          onSelect: () => void remove(targets),
          hidden: !canDelete,
        },
      ]
    },
    [
      activeSelection,
      canDelete,
      canDownload,
      canMkdir,
      canMove,
      canRead,
      canRemote,
      canRename,
      canShare,
      canWrite,
      copyLink,
      copyPaths,
      openEntry,
      openModalFor,
      openPreview,
      quickDownload,
      refreshAll,
      remove,
    ],
  )

  const handleEntryContextMenu = useCallback(
    (entry: Entry, colPath: string, targets: Entry[], position: { x: number; y: number }) => {
      openMenu(
        position,
        buildMenu(targets, colPath),
        targets.length > 1 ? `已选 ${targets.length} 项` : entry.name,
      )
    },
    [buildMenu, openMenu],
  )

  const handleEmptyContextMenu = useCallback(
    (colPath: string, position: { x: number; y: number }) => {
      openMenu(position, buildMenu([], colPath), colPath)
    },
    [buildMenu, openMenu],
  )

  // File-browser keyboard shortcuts scoped to the active column (never fires
  // while typing in inputs, modals, or while interacting inside PreviewPane).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (target?.closest('[aria-label="文件预览"]')) return
      if (previewMaximized || newFolderOpen || renaming || batchRenaming || uploadOpen || remoteOpen) {
        return
      }
      const sel = activeSelection
      if (!sel) return
      const items = sel.api.selectedItems

      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        e.preventDefault()
        sel.api.selectAll()
      } else if (e.key === 'Escape') {
        sel.api.clear()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const entries = sel.entries
        const currentIdx = sel.api.cursor
          ? entries.findIndex((item) => item.path === sel.api.cursor)
          : -1
        let nextIdx = currentIdx < 0 ? (delta > 0 ? 0 : entries.length - 1) : currentIdx + delta
        nextIdx = Math.max(0, Math.min(entries.length - 1, nextIdx))
        sel.api.moveCursor(delta, e.shiftKey)
        // Follow cursor in right preview pane when preview is already open.
        if (previewOpen && !e.shiftKey && entries[nextIdx] && !entries[nextIdx].isDir) {
          openPreview(entries[nextIdx], sel.colPath)
        }
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        sel.api.moveCursor(e.key === 'Home' ? -sel.entries.length : sel.entries.length, e.shiftKey)
      } else if (e.key === ' ' && items.length === 1 && !items[0].isDir) {
        e.preventDefault()
        if (previewOpen && previewEntry?.id === items[0].id) {
          setPreviewOpen(false)
        } else {
          openPreview(items[0], sel.colPath)
        }
      } else if (e.key === 'Enter' && items.length === 1) {
        e.preventDefault()
        openEntry(items[0], sel.colPath)
      } else if (e.key === 'F2' && items.length === 1 && canRename) {
        e.preventDefault()
        setRenaming(items[0])
      } else if (e.key === 'Delete' && items.length > 0 && canDelete) {
        e.preventDefault()
        void remove(items)
      } else if (e.key === 'F5') {
        e.preventDefault()
        refreshAll()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    activeSelection,
    batchRenaming,
    canDelete,
    canRename,
    newFolderOpen,
    openEntry,
    openPreview,
    previewEntry?.id,
    previewMaximized,
    previewOpen,
    refreshAll,
    remoteOpen,
    remove,
    renaming,
    uploadOpen,
  ])

  useEdgeSwipe(
    () => {
      if (path === '/') return
      const parent = path.slice(0, path.lastIndexOf('/')) || '/'
      onNavigate(`/files${parent === '/' ? '' : parent}`)
    },
    !isWide,
  )

  const viewForPath = useCallback(
    (colPath: string): ViewMode => viewByPath[colPath] ?? 'list',
    [viewByPath],
  )

  const setViewForPath = useCallback((colPath: string, next: ViewMode) => {
    setViewByPath((prev) => {
      if (prev[colPath] === next) return prev
      const updated = { ...prev, [colPath]: next }
      saveViewByPath(updated)
      return updated
    })
  }, [])

  const activeView = viewForPath(activeColumnPath)
  const anyVisibleGrid = useMemo(
    () => effectiveLayers.visible.some((colPath) => viewForPath(colPath) === 'grid'),
    [effectiveLayers.visible, viewForPath],
  )

  const updateThumbSize = useCallback((next: number) => {
    const clamped = Math.max(THUMB_MIN_PX, Math.min(THUMB_MAX_PX, Math.round(next)))
    setThumbSize(clamped)
    try {
      localStorage.setItem(THUMB_SIZE_KEY, String(clamped))
    } catch {
      /* ignore */
    }
  }, [])

  const toggleNested = () => {
    setNestedEnabled((prev) => {
      const next = !prev
      localStorage.setItem('tdrive.nestedColumns', String(next))
      if (!next) setHiddenPaths([])
      return next
    })
  }

  const togglePreviewPane = () => {
    setPreviewOpen((prev) => {
      const next = !prev
      if (next && !previewEntry) {
        const firstSelectedFile = activeSelection?.api.selectedItems.find((e) => !e.isDir)
        if (firstSelectedFile && activeSelection) {
          setPreviewEntry(firstSelectedFile)
          setPreviewSourcePath(activeSelection.colPath)
        }
      }
      if (!next) setPreviewMaximized(false)
      return next
    })
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      const nextOrder = sortOrder === 'asc' ? 'desc' : 'asc'
      setSortOrder(nextOrder)
      localStorage.setItem('tdrive.sortOrder', nextOrder)
    } else {
      setSortField(field)
      const nextOrder = field === 'name' ? 'asc' : 'desc'
      setSortOrder(nextOrder)
      localStorage.setItem('tdrive.sortField', field)
      localStorage.setItem('tdrive.sortOrder', nextOrder)
    }
  }

  // Compute clamped pixel width for the right preview pane in split mode.
  const showSplitPreview = previewOpen && isWide && !previewMaximized
  const clampedPreviewPx = useMemo(() => {
    if (!containerWidth) return 480
    const maxPreview = Math.max(MIN_PREVIEW_PX, containerWidth - MIN_FILES_PX)
    const desired = Math.round(containerWidth * previewRatio)
    return Math.max(MIN_PREVIEW_PX, Math.min(maxPreview, desired))
  }, [containerWidth, previewRatio])

  // Draggable vertical splitter between left file area and right preview pane.
  const handleSplitterPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      const host = workspaceRef.current
      if (!host) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      setResizingSplit(true)

      const updateRatio = (clientX: number) => {
        const rect = host.getBoundingClientRect()
        if (rect.width <= 0) return
        const rawPreviewPx = rect.right - clientX
        const maxPreview = Math.max(MIN_PREVIEW_PX, rect.width - MIN_FILES_PX)
        const clamped = Math.max(MIN_PREVIEW_PX, Math.min(maxPreview, rawPreviewPx))
        const ratio = clamped / rect.width
        setPreviewRatio(ratio)
      }

      const onMove = (moveEvent: PointerEvent) => {
        updateRatio(moveEvent.clientX)
      }
      const onUp = (upEvent: PointerEvent) => {
        setResizingSplit(false)
        const rect = host.getBoundingClientRect()
        if (rect.width > 0) {
          const rawPreviewPx = rect.right - upEvent.clientX
          const maxPreview = Math.max(MIN_PREVIEW_PX, rect.width - MIN_FILES_PX)
          const clamped = Math.max(MIN_PREVIEW_PX, Math.min(maxPreview, rawPreviewPx))
          try {
            localStorage.setItem('tdrive.previewRatio', String(clamped / rect.width))
          } catch {
            /* ignore */
          }
        }
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [],
  )

  const resetSplitRatio = useCallback(() => {
    setPreviewRatio(DEFAULT_PREVIEW_RATIO)
    try {
      localStorage.setItem('tdrive.previewRatio', String(DEFAULT_PREVIEW_RATIO))
    } catch {
      /* ignore */
    }
  }, [])

  const breadcrumbs = useMemo(() => buildBreadcrumbs(path), [path])
  const showColumnHeaders = isNestedActive && chainPaths.length > 1
  const currentSelCount = activeSelection?.api.size ?? 0
  const currentSelItems = activeSelection?.api.selectedItems ?? []

  return (
    <div
      ref={workspaceRef}
      className={clsx('flex h-full min-h-0 min-w-0 overflow-hidden', resizingSplit && 'select-none cursor-col-resize')}
    >
      {/* Left Pane: Toolbar + Optional Left Hidden Layers Rail + Nested Folder Columns */}
      <div
        ref={leftPaneRef}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <Toolbar
          breadcrumbs={breadcrumbs}
          hiddenSet={new Set(effectiveLayers.hidden)}
          onNavigate={(crumbPath) => {
            setHiddenPaths((prev) => prev.filter((p) => p !== crumbPath))
            onNavigate(`/files${crumbPath === '/' ? '' : crumbPath}`)
          }}
          view={activeView}
          setView={(next) => setViewForPath(activeColumnPath, next)}
          activeLayerName={
            activeColumnPath === '/'
              ? '全部文件'
              : activeColumnPath.slice(activeColumnPath.lastIndexOf('/') + 1)
          }
          showThumbSize={anyVisibleGrid}
          thumbSize={thumbSize}
          onThumbSizeChange={updateThumbSize}
          sortField={sortField}
          sortOrder={sortOrder}
          onSort={handleSort}
          nestedEnabled={nestedEnabled}
          onToggleNested={toggleNested}
          previewOpen={previewOpen}
          onTogglePreview={togglePreviewPane}
          onUpload={() => openModalFor(activeColumnPath, 'upload')}
          onNewFolder={() => openModalFor(activeColumnPath, 'mkdir')}
          onRemote={() => openModalFor(activeColumnPath, 'remote')}
          canUpload={canWrite}
          canMkdir={canMkdir}
          canRemote={canRemote}
        />

        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {isNestedActive && effectiveLayers.hidden.length > 0 && (
            <HiddenLayersRail
              hiddenPaths={effectiveLayers.hidden}
              autoHiddenSet={effectiveLayers.autoHiddenSet}
              manualHiddenCount={effectiveLayers.manualHiddenCount}
              chainPaths={chainPaths}
              onUnhide={unhideLayer}
              onUnhideAll={unhideAllLayers}
            />
          )}

          <div
            ref={columnsScrollRef}
            className="flex min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
          >
            {effectiveLayers.visible.map((colPath) => {
              const depth = chainPaths.indexOf(colPath)
              const openedChildPath =
                depth >= 0 && depth + 1 < chainPaths.length ? chainPaths[depth + 1] : null
              return (
                <FolderColumn
                  key={colPath}
                  path={colPath}
                  depth={Math.max(0, depth)}
                  isActive={activeColumnPath === colPath}
                  openedChildPath={isNestedActive ? openedChildPath : null}
                  previewEntryId={previewOpen ? (previewEntry?.id ?? null) : null}
                  previewOpen={previewOpen}
                  showHeader={showColumnHeaders}
                  canHide={effectiveLayers.visible.length > 1}
                  visibleColumnCount={effectiveLayers.visible.length}
                  view={viewForPath(colPath)}
                  onViewChange={setViewForPath}
                  thumbSize={thumbSize}
                  sortField={sortField}
                  sortOrder={sortOrder}
                  onSort={handleSort}
                  listingCache={listingCacheRef.current}
                  onListingLoaded={handleListingLoaded}
                  onActivate={setActiveColumnPath}
                  onHide={hideLayer}
                  onOpenEntry={(entry, srcPath) => openEntry(entry, srcPath)}
                  onPreviewFile={(entry, srcPath) => openPreview(entry, srcPath)}
                  onEntryContextMenu={handleEntryContextMenu}
                  onEmptyContextMenu={handleEmptyContextMenu}
                  onSelectionSnapshot={handleSelectionSnapshot}
                  onDownload={quickDownload}
                  onDelete={(entry) => void remove([entry])}
                  onUploadFiles={(files, targetPath) => void startUpload(files, targetPath)}
                  onOpenUploadModal={(targetPath) => openModalFor(targetPath, 'upload')}
                  canWrite={canWrite}
                  canDownload={canDownload}
                  canDelete={canDelete}
                  reloadVersion={reloadVersion}
                />
              )
            })}
          </div>
        </div>

        {/* Confined inside the left files workspace so it never overlaps the right preview pane's controls. */}
        {currentSelCount > 0 && activeSelection && (
          <SelectionBar
            count={currentSelCount}
            allSelected={currentSelCount === activeSelection.entries.length}
            entries={currentSelItems}
            onSelectAll={() =>
              currentSelCount === activeSelection.entries.length
                ? activeSelection.api.clear()
                : activeSelection.api.selectAll()
            }
            onClear={activeSelection.api.clear}
            onRename={() => setRenaming(currentSelItems[0] ?? null)}
            onBatchRename={() => setBatchRenaming(currentSelItems)}
            onMove={() => setMoving([...activeSelection.api.selected])}
            onDownload={() => currentSelItems.filter((e) => !e.isDir).forEach((e) => void quickDownload(e))}
            onDelete={() => void remove(currentSelItems)}
            canRename={canRename}
            canMove={canMove}
            canDownload={canDownload}
            canDelete={canDelete}
          />
        )}
      </div>

      {/* Draggable vertical splitter between Files and Preview */}
      {showSplitPreview && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整文件列表与预览面板比例"
          tabIndex={0}
          title="拖拽调整左右比例 · 双击重置"
          onPointerDown={handleSplitterPointerDown}
          onDoubleClick={resetSplitRatio}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              setPreviewRatio((r) => Math.min(0.75, r + 0.04))
            } else if (e.key === 'ArrowRight') {
              e.preventDefault()
              setPreviewRatio((r) => Math.max(0.24, r - 0.04))
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              resetSplitRatio()
            }
          }}
          className="group/split relative z-20 flex w-2.5 shrink-0 cursor-col-resize items-center justify-center touch-none bg-transparent"
        >
          <div
            className={clsx(
              'h-full w-px transition-colors',
              resizingSplit
                ? 'bg-[var(--color-clay)]'
                : 'bg-[var(--line)] group-hover/split:bg-[var(--color-clay)]',
            )}
          />
          <div
            className={clsx(
              'pointer-events-none absolute h-10 w-1 rounded-full transition-colors',
              resizingSplit
                ? 'bg-[var(--color-clay)]'
                : 'bg-[var(--line-strong)] group-hover/split:bg-[var(--color-clay)]',
            )}
          />
        </div>
      )}

      {/* Right Pane: Side-by-side Preview (or Fullscreen/Mobile Overlay) */}
      {previewOpen && (
        <div
          style={showSplitPreview ? { width: `${clampedPreviewPx}px` } : undefined}
          className={clsx(
            showSplitPreview ? 'relative flex h-full shrink-0 flex-col overflow-hidden' : '',
            resizingSplit && 'pointer-events-none',
          )}
        >
          <PreviewPane
            entries={previewSiblingList}
            entry={previewEntry}
            onSelectEntry={(next) => setPreviewEntry(next)}
            onClose={() => {
              setPreviewOpen(false)
              setPreviewMaximized(false)
            }}
            onDownload={quickDownload}
            maximized={!isWide || previewMaximized}
            canMaximize={isWide}
            onToggleMaximize={() => setPreviewMaximized((v) => !v)}
          />
        </div>
      )}

      <ContextMenu state={menu} onClose={closeMenu} />

      <DownloadDialog entry={downloadTarget} onClose={() => setDownloadTarget(null)} />

      <NewFolderModal
        open={newFolderOpen}
        parent={modalPath}
        onClose={() => setNewFolderOpen(false)}
        onCreated={refreshAll}
      />
      <RenameModal entry={renaming} onClose={() => setRenaming(null)} onRenamed={refreshAll} />
      <BatchRename
        open={batchRenaming !== null}
        entries={batchRenaming ?? []}
        onClose={() => setBatchRenaming(null)}
        onDone={refreshAll}
      />
      <RemoteModal open={remoteOpen} path={modalPath} onClose={() => setRemoteOpen(false)} />
      <UploadModal
        open={uploadOpen}
        destinationPath={modalPath}
        localEnabled={(status?.localEnabled ?? false) && can(user, 'uploadLocal')}
        onClose={() => setUploadOpen(false)}
        onBrowserFiles={(files) => void startUpload(files, modalPath)}
        onLocalStarted={refreshAll}
      />
      <MovePicker
        open={moving !== null}
        sources={moving ?? []}
        onClose={() => setMoving(null)}
        onMoved={() => {
          toast('已移动', 'success')
          activeSelection?.api.clear()
          refreshAll()
        }}
      />
    </div>
  )
}

/**
 * Compact left vertical rail that holds both manually hidden and automatically
 * tucked (space-constrained) folder layers so users can inspect or restore any
 * layer in one click.
 */
function HiddenLayersRail({
  hiddenPaths,
  autoHiddenSet,
  manualHiddenCount,
  chainPaths,
  onUnhide,
  onUnhideAll,
}: {
  hiddenPaths: string[]
  autoHiddenSet: Set<string>
  manualHiddenCount: number
  chainPaths: string[]
  onUnhide: (colPath: string) => void
  onUnhideAll: () => void
}) {
  return (
    <aside
      aria-label="已隐藏目录层"
      className="flex w-11 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-[var(--line)] bg-[var(--sunk)]/70 px-1 py-2"
    >
      {manualHiddenCount > 1 && (
        <button
          type="button"
          onClick={onUnhideAll}
          title={`展开全部 ${manualHiddenCount} 个手动隐藏层`}
          aria-label="展开全部已隐藏层"
          className="flex w-8 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] py-1.5 text-[10px] font-medium text-[var(--color-clay)] transition-colors hover:border-[var(--color-clay)] hover:bg-[var(--clay-soft)]"
        >
          <ChevronsRight size={13} />
          <span className="tabular-nums">{manualHiddenCount}</span>
        </button>
      )}

      {hiddenPaths.map((colPath) => {
        const depth = chainPaths.indexOf(colPath) + 1
        const label = colPath === '/' ? '全部文件' : colPath.slice(colPath.lastIndexOf('/') + 1)
        const isAuto = autoHiddenSet.has(colPath)
        return (
          <button
            key={colPath}
            type="button"
            onClick={() => onUnhide(colPath)}
            title={
              isAuto
                ? `空间不足自动收起第 ${depth} 层：${colPath === '/' ? '全部文件' : colPath}（点击切换显示）`
                : `点击显示第 ${depth} 层：${colPath === '/' ? '全部文件' : colPath}`
            }
            aria-label={`显示已隐藏目录层 ${label}`}
            className={clsx(
              'group/tab flex w-8 shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-[var(--radius-control)] border px-1 py-2 text-[var(--muted)] transition-colors hover:border-[var(--color-clay)] hover:bg-[var(--clay-soft)] hover:text-[var(--ink)]',
              isAuto
                ? 'border-dashed border-[var(--line-strong)] bg-[var(--surface)]/80'
                : 'border-[var(--line)] bg-[var(--surface)]',
            )}
          >
            <PanelLeftOpen
              size={12}
              className="shrink-0 text-[var(--faint)] transition-colors group-hover/tab:text-[var(--color-clay)]"
            />
            <span className="text-[10px] font-medium tabular-nums text-[var(--faint)]">L{depth}</span>
            <span
              className="max-h-28 overflow-hidden text-ellipsis whitespace-nowrap text-xs font-medium tracking-wider"
              style={{ writingMode: 'vertical-rl' }}
            >
              {label}
            </span>
          </button>
        )
      })}
    </aside>
  )
}

function Toolbar({
  breadcrumbs,
  hiddenSet,
  onNavigate,
  view,
  setView,
  activeLayerName,
  showThumbSize,
  thumbSize,
  onThumbSizeChange,
  sortField,
  sortOrder,
  onSort,
  nestedEnabled,
  onToggleNested,
  previewOpen,
  onTogglePreview,
  onUpload,
  onNewFolder,
  onRemote,
  canUpload,
  canMkdir,
  canRemote,
}: {
  breadcrumbs: Crumb[]
  hiddenSet: Set<string>
  onNavigate: (crumbPath: string) => void
  view: ViewMode
  setView: (v: ViewMode) => void
  activeLayerName: string
  showThumbSize: boolean
  thumbSize: number
  onThumbSizeChange: (next: number) => void
  sortField: SortField
  sortOrder: SortOrder
  onSort: (field: SortField) => void
  nestedEnabled: boolean
  onToggleNested: () => void
  previewOpen: boolean
  onTogglePreview: () => void
  onUpload: () => void
  onNewFolder: () => void
  onRemote: () => void
  canUpload: boolean
  canMkdir: boolean
  canRemote: boolean
}) {
  return (
    <div className="sticky top-0 z-20 shrink-0 border-b border-[var(--line)] bg-[var(--bg)]/85 px-2.5 py-2 backdrop-blur sm:px-3.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <nav className="flex min-w-[7rem] flex-1 items-center gap-0.5 overflow-x-auto text-sm">
          {breadcrumbs.map((crumb, i) => {
            const isHidden = hiddenSet.has(crumb.path)
            return (
              <span key={crumb.path} className="flex shrink-0 items-center gap-0.5">
                {i > 0 && <ChevronRight size={13} className="text-[var(--faint)]" />}
                <button
                  onClick={() => onNavigate(crumb.path)}
                  title={isHidden ? '此层已隐藏，点击恢复并定位' : crumb.path}
                  className={clsx(
                    'flex items-center gap-1 rounded px-1.5 py-1 transition-colors hover:bg-[var(--sunk)]',
                    i === breadcrumbs.length - 1
                      ? 'font-medium text-[var(--ink)]'
                      : isHidden
                        ? 'text-[var(--faint)] underline decoration-dashed underline-offset-4'
                        : 'text-[var(--muted)]',
                  )}
                >
                  {i === 0 ? <Home size={14} /> : crumb.name}
                </button>
              </span>
            )
          })}
        </nav>

        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
          <SortMenu sortField={sortField} sortOrder={sortOrder} onSort={onSort} />

          <div className="flex items-center rounded-[var(--radius-control)] border border-[var(--line)] p-0.5">
            <button
              onClick={() => setView('list')}
              aria-label="列表视图"
              title={`将当前层「${activeLayerName}」切换为列表视图`}
              className={clsx(
                'rounded-md p-1.5 transition-colors',
                view === 'list' ? 'bg-[var(--sunk)] text-[var(--ink)]' : 'text-[var(--faint)]',
              )}
            >
              <List size={14} />
            </button>
            <button
              onClick={() => setView('grid')}
              aria-label="九宫格缩略图视图"
              title={`将当前层「${activeLayerName}」切换为九宫格缩略图视图`}
              className={clsx(
                'rounded-md p-1.5 transition-colors',
                view === 'grid' ? 'bg-[var(--sunk)] text-[var(--ink)]' : 'text-[var(--faint)]',
              )}
            >
              <LayoutGrid size={14} />
            </button>
          </div>

          {showThumbSize && (
            <div
              className="flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--line)] px-1.5 py-1"
              title={`缩略图尺寸：${thumbSize}px（拖动滑块或点击加减实时调整）`}
            >
              <button
                type="button"
                aria-label="缩小缩略图"
                onClick={() => onThumbSizeChange(thumbSize - 20)}
                disabled={thumbSize <= THUMB_MIN_PX}
                className="rounded p-0.5 text-[var(--muted)] transition-colors hover:bg-[var(--sunk)] hover:text-[var(--ink)] disabled:opacity-35"
              >
                <Minus size={12} />
              </button>
              <input
                type="range"
                aria-label="调整缩略图大小"
                min={THUMB_MIN_PX}
                max={THUMB_MAX_PX}
                step={8}
                value={thumbSize}
                onChange={(e) => onThumbSizeChange(Number(e.target.value))}
                className="h-1 w-16 cursor-pointer appearance-none rounded-full bg-[var(--sunk)] accent-[var(--color-clay)] sm:w-20"
              />
              <button
                type="button"
                aria-label="放大缩略图"
                onClick={() => onThumbSizeChange(thumbSize + 20)}
                disabled={thumbSize >= THUMB_MAX_PX}
                className="rounded p-0.5 text-[var(--muted)] transition-colors hover:bg-[var(--sunk)] hover:text-[var(--ink)] disabled:opacity-35"
              >
                <Plus size={12} />
              </button>
              <span className="hidden w-9 text-right text-[10px] tabular-nums text-[var(--faint)] sm:inline">
                {thumbSize}px
              </span>
            </div>
          )}

          <IconButton
            label={nestedEnabled ? '多层分栏嵌套（已开启）' : '多层分栏嵌套（已关闭）'}
            onClick={onToggleNested}
            className={clsx(
              'hidden !p-1.5 md:inline-flex',
              nestedEnabled && 'bg-[var(--sunk)] !text-[var(--ink)]',
            )}
          >
            <Columns3 size={15} />
          </IconButton>

          <IconButton
            label={previewOpen ? '关闭右侧预览栏' : '打开右侧预览栏'}
            onClick={onTogglePreview}
            className={clsx(
              'hidden !p-1.5 md:inline-flex',
              previewOpen && 'bg-[var(--clay-soft)] !text-[var(--color-clay)]',
            )}
          >
            <PanelRight size={15} />
          </IconButton>

          {canMkdir && (
            <IconButton label="新建目录" onClick={onNewFolder} className="!p-1.5">
              <FolderPlus size={15} />
            </IconButton>
          )}
          {canRemote && (
            <IconButton label="离线下载" onClick={onRemote} className="!p-1.5">
              <CloudDownload size={15} />
            </IconButton>
          )}
          {canUpload && (
            <Button
              variant="primary"
              icon={<Upload size={14} />}
              onClick={onUpload}
              className="!px-2.5 !py-1.5 text-xs"
            >
              <span>上传</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function SortMenu({
  sortField,
  sortOrder,
  onSort,
}: {
  sortField: SortField
  sortOrder: SortOrder
  onSort: (field: SortField) => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false)
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const fields: { id: SortField; label: string }[] = [
    { id: 'name', label: '名称' },
    { id: 'size', label: '大小' },
    { id: 'time', label: '修改时间' },
  ]

  return (
    <div className="relative" ref={menuRef}>
      <IconButton
        label="排序方式"
        onClick={() => setOpen((prev) => !prev)}
        className={clsx(open && 'bg-[var(--sunk)]')}
      >
        <ArrowUpDown size={15} />
      </IconButton>

      {open && (
        <div className="surface absolute right-0 top-full z-40 mt-1 w-40 p-1 shadow-lg fade-in">
          <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--faint)]">排序方式</div>
          {fields.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                onSort(f.id)
                setOpen(false)
              }}
              className="row w-full !justify-between rounded px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--sunk)]"
            >
              <span>{f.label}</span>
              {sortField === f.id && (
                <span className="flex items-center gap-1 text-[var(--color-clay)]">
                  {sortOrder === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SelectionBar({
  count,
  allSelected,
  entries,
  onSelectAll,
  onClear,
  onRename,
  onBatchRename,
  onMove,
  onDownload,
  onDelete,
  canRename,
  canMove,
  canDownload,
  canDelete,
}: {
  count: number
  allSelected: boolean
  entries: Entry[]
  onSelectAll: () => void
  onClear: () => void
  onRename: () => void
  onBatchRename: () => void
  onMove: () => void
  onDownload: () => void
  onDelete: () => void
  canRename: boolean
  canMove: boolean
  canDownload: boolean
  canDelete: boolean
}) {
  const files = entries.filter((e) => !e.isDir)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3 md:bottom-4">
      <div className="pointer-events-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[var(--line-strong)] bg-[var(--surface)]/95 px-3 py-1.5 shadow-lg backdrop-blur-md rise-in">
        <span className="mr-1 shrink-0 text-xs font-medium text-[var(--ink)]">已选 {count} 项</span>
        <div className="h-4 w-px shrink-0 bg-[var(--line)]" />
        <button onClick={onSelectAll} className="btn btn-ghost !px-2 !py-1 text-xs">
          {allSelected ? '取消全选' : '全选'}
        </button>
        {canRename && count === 1 && (
          <button onClick={onRename} className="btn btn-ghost !px-2 !py-1 text-xs" title="重命名">
            <Pencil size={13} className="text-[var(--muted)]" />
            <span className="hidden lg:inline">重命名</span>
          </button>
        )}
        {canRename && count > 1 && (
          <button onClick={onBatchRename} className="btn btn-ghost !px-2 !py-1 text-xs" title="批量重命名">
            <Rows3 size={13} className="text-[var(--muted)]" />
            <span className="hidden lg:inline">批量重命名</span>
          </button>
        )}
        {canMove && (
          <button onClick={onMove} className="btn btn-ghost !px-2 !py-1 text-xs" title="移动到…">
            <FolderInput size={13} className="text-[var(--muted)]" />
            <span className="hidden lg:inline">移动</span>
          </button>
        )}
        {canDownload && files.length > 0 && (
          <button onClick={onDownload} className="btn btn-ghost !px-2 !py-1 text-xs" title="下载">
            <Download size={13} className="text-[var(--muted)]" />
            <span className="hidden lg:inline">下载</span>
          </button>
        )}
        {canDelete && (
          <button onClick={onDelete} className="btn btn-danger !px-2 !py-1 text-xs" title="删除">
            <Trash2 size={13} />
            <span className="hidden lg:inline">删除</span>
          </button>
        )}
        <div className="h-4 w-px shrink-0 bg-[var(--line)]" />
        <IconButton
          label="取消选择"
          onClick={onClear}
          className="!p-1 text-[var(--faint)] hover:text-[var(--ink)]"
        >
          <X size={14} />
        </IconButton>
      </div>
    </div>
  )
}

function NewFolderModal({
  open,
  parent,
  onClose,
  onCreated,
}: {
  open: boolean
  parent: string
  onClose: () => void
  onCreated: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setName('')
      setError(null)
    }
  }, [open])

  const submit = async () => {
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await api.mkdir(`${parent === '/' ? '' : parent}/${name.trim()}`)
      onCreated()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建目录"
      description={`在 ${parent} 中创建目录。目录信息将以标签形式记录至 Telegram 存储频道，支持通过重建索引恢复。`}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            创建
          </Button>
        </>
      }
    >
      <Field label="名称" error={error ?? undefined}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
          placeholder="例如 电影"
          autoFocus
        />
      </Field>
    </Modal>
  )
}

function RenameModal({
  entry,
  onClose,
  onRenamed,
}: {
  entry: Entry | null
  onClose: () => void
  onRenamed: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (entry) {
      setName(entry.name)
      setError(null)
    }
  }, [entry])

  const submit = async () => {
    if (!entry || !name.trim() || name === entry.name) return onClose()
    setBusy(true)
    setError(null)
    try {
      await api.rename(entry.path, name.trim())
      onRenamed()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={entry !== null}
      onClose={onClose}
      title="重命名"
      description="Telegram 对应分卷消息的标题将同步更新。"
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      <Field label="新名称" error={error ?? undefined}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
          autoFocus
        />
      </Field>
    </Modal>
  )
}

function UploadModal({
  open,
  destinationPath,
  localEnabled,
  onClose,
  onBrowserFiles,
  onLocalStarted,
}: {
  open: boolean
  destinationPath: string
  localEnabled: boolean
  onClose: () => void
  onBrowserFiles: (files: FileList) => void
  onLocalStarted: () => void
}) {
  const browserInput = useRef<HTMLInputElement>(null)
  const [listing, setListing] = useState<LocalListing | null>(null)
  const [localPath, setLocalPath] = useState('/')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [localLoading, setLocalLoading] = useState(false)
  const [localBusy, setLocalBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setListing(null)
    setLocalPath('/')
    setSelected(new Set())
    setLocalError(null)
    if (!localEnabled) return

    let cancelled = false
    setLocalLoading(true)
    void api
      .localList('/')
      .then((next) => {
        if (!cancelled) setListing(next)
      })
      .catch((err) => {
        if (!cancelled) setLocalError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLocalLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, localEnabled])

  const browse = async (nextPath: string) => {
    setLocalLoading(true)
    setLocalError(null)
    try {
      const next = await api.localList(nextPath)
      setListing(next)
      setLocalPath(next.path)
      setSelected(new Set())
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err))
    } finally {
      setLocalLoading(false)
    }
  }

  const toggle = (entry: LocalEntry) => {
    if (entry.isDir) {
      void browse(entry.path)
      return
    }
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(entry.path)) next.delete(entry.path)
      else next.add(entry.path)
      return next
    })
  }

  const startLocalUploads = async () => {
    const entries = listing?.entries.filter((entry) => selected.has(entry.path) && !entry.isDir) ?? []
    if (entries.length === 0) return

    setLocalBusy(true)
    setLocalError(null)
    let started = 0
    let failed = 0
    let firstError = ''
    try {
      for (const entry of entries) {
        try {
          await api.localUpload({ sourcePath: entry.path, path: destinationPath })
          started += 1
        } catch (err) {
          failed += 1
          if (!firstError) firstError = err instanceof Error ? err.message : String(err)
        }
      }
      if (started > 0) {
        onLocalStarted()
        toast(`已将 ${started} 个本地文件加入上传队列`, 'success')
      }
      if (failed > 0) {
        setLocalError(`${failed} 个文件添加失败${firstError ? `：${firstError}` : ''}`)
      } else {
        onClose()
      }
    } finally {
      setLocalBusy(false)
    }
  }

  const parentPath = localPath === '/' ? '/' : localPath.slice(0, localPath.lastIndexOf('/')) || '/'
  const selectedCount = selected.size
  const files = listing?.entries.filter((entry) => !entry.isDir) ?? []
  const allFilesSelected = files.length > 0 && files.every((entry) => selected.has(entry.path))
  const selectAllFiles = (next: boolean) =>
    setSelected(next ? new Set(files.map((entry) => entry.path)) : new Set())

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="上传文件"
      description={`上传到 ${destinationPath}`}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            loading={localBusy}
            disabled={!localEnabled || selectedCount === 0}
            onClick={() => void startLocalUploads()}
          >
            上传所选 {selectedCount} 个 VPS 文件
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <div className="mb-2 flex items-center gap-2">
            <Upload size={15} className="text-[var(--color-clay)]" />
            <h3 className="text-sm font-medium">从浏览器上传</h3>
          </div>
          <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-dashed border-[var(--line-strong)] bg-[var(--sunk)]/45 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              选择当前设备中的文件，由浏览器分片上传至 TDrive。
            </p>
            <Button variant="outline" onClick={() => browserInput.current?.click()}>
              选择文件
            </Button>
            <input
              ref={browserInput}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files?.length) {
                  onBrowserFiles(event.target.files)
                  onClose()
                }
                event.target.value = ''
              }}
            />
          </div>
        </section>

        <section className="border-t border-[var(--line)] pt-5">
          <div className="mb-2 flex items-center gap-2">
            <FolderOpen size={15} className="text-[var(--color-clay)]" />
            <div>
              <h3 className="text-sm font-medium">VPS 本地文件</h3>
              <p className="text-xs text-[var(--muted)]">服务器直接读取挂载路径，不占用浏览器带宽与本地连接。</p>
            </div>
          </div>

          {!localEnabled ? (
            <p className="rounded-[var(--radius-card)] bg-[var(--sunk)] p-4 text-xs leading-relaxed text-[var(--muted)]">
              未配置 VPS 挂载目录或当前账号无此权限。管理员可在「设置 → 存储与暂存」中配置挂载路径（Docker
              默认路径通常为 <span className="mx-1 font-[family-name:var(--font-mono)]">/vps</span>）。
            </p>
          ) : (
            <div className="rounded-[var(--radius-card)] border border-[var(--line)]">
              <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)] px-2 py-1.5">
                <IconButton
                  label="返回上一级"
                  disabled={localPath === '/'}
                  onClick={() => void browse(parentPath)}
                >
                  <ChevronLeft size={15} />
                </IconButton>
                {listing?.breadcrumbs.map((crumb, index) => (
                  <span key={crumb.path} className="flex shrink-0 items-center gap-0.5">
                    {index > 0 && <ChevronRight size={12} className="text-[var(--faint)]" />}
                    <button
                      className={clsx(
                        'rounded px-1.5 py-1 text-xs transition-colors hover:bg-[var(--sunk)]',
                        index === listing.breadcrumbs.length - 1
                          ? 'font-medium text-[var(--ink)]'
                          : 'text-[var(--muted)]',
                      )}
                      onClick={() => void browse(crumb.path)}
                    >
                      {index === 0 ? 'VPS' : crumb.name}
                    </button>
                  </span>
                ))}
              </div>

              {localError && <p className="px-3 pt-3 text-xs text-[var(--color-danger)]">{localError}</p>}
              {localLoading ? (
                <div className="flex justify-center py-10">
                  <Spinner />
                </div>
              ) : listing && listing.entries.length > 0 ? (
                <div className="max-h-64 overflow-y-auto p-1.5">
                  {files.length > 0 && (
                    <div className="flex items-center gap-2 px-1.5 pb-1">
                      <Checkbox
                        checked={allFilesSelected}
                        indeterminate={selectedCount > 0 && !allFilesSelected}
                        onChange={selectAllFiles}
                        label={allFilesSelected ? '取消全选' : '全选当前目录'}
                      />
                      <span className="text-[11px] text-[var(--faint)]">
                        {selectedCount > 0 ? `已选 ${selectedCount} 个文件` : `${files.length} 个文件`}
                      </span>
                    </div>
                  )}
                  {listing.entries.map((entry) => (
                    <div
                      key={entry.path}
                      role="button"
                      tabIndex={0}
                      className="row w-full cursor-pointer !justify-between text-left data-[selected=true]:bg-[var(--clay-soft)]"
                      data-selected={selected.has(entry.path)}
                      onClick={() => toggle(entry)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          toggle(entry)
                        }
                      }}
                    >
                      {entry.isDir ? (
                        <ChevronRight size={14} className="ml-2.5 mr-1.5 shrink-0 text-[var(--faint)]" />
                      ) : (
                        <Checkbox
                          checked={selected.has(entry.path)}
                          onChange={() => toggle(entry)}
                          label={`选择 ${entry.name}`}
                        />
                      )}
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <EntryIcon name={entry.name} isDir={entry.isDir} size={16} />
                        <span className="truncate text-sm">{entry.name}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-[var(--muted)]">
                        {entry.isDir ? '目录' : formatBytes(entry.size)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-10 text-center text-xs text-[var(--muted)]">当前目录为空</p>
              )}
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}

function RemoteModal({
  open,
  path,
  onClose,
}: {
  open: boolean
  path: string
  onClose: () => void
}) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setUrl('')
      setName('')
      setError(null)
    }
  }, [open])

  const submit = async () => {
    if (!url.trim()) return
    setBusy(true)
    setError(null)
    try {
      await api.remoteUpload({ url: url.trim(), path, name: name.trim() || undefined })
      toast('已提交离线下载任务，可在「传输」中查看进度', 'success')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="离线下载"
      description={`由服务器直接抓取文件并存入 ${path}，不占用浏览器带宽。`}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            开始下载
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="链接" error={error ?? undefined}>
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/file.mkv"
            autoFocus
          />
        </Field>
        <Field label="文件名" hint="留空使用 URL 中的默认文件名">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="可选" />
        </Field>
      </div>
    </Modal>
  )
}

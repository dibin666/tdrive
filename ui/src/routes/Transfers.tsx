import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  ClipboardCopy,
  CloudDownload,
  Download,
  HardDrive,
  Inbox,
  Layers,
  Link2,
  RotateCw,
  Rows2,
  Rows3,
  Search,
  Server,
  Trash2,
  Upload as UploadIcon,
  X,
} from 'lucide-react'
import { api, type TransferRow, type TransferSummary } from '../lib/api'
import { copyText, COPY_FAILED } from '../lib/clipboard'
import { events, type ServerEvent } from '../lib/events'
import { formatBytes, formatDate, formatDateTime, formatDuration, formatSpeed } from '../lib/format'
import { uploads, type Transfer } from '../lib/uploads'
import { downloads, type LocalDownload } from '../lib/downloads'
import { useApp } from '../app/context'
import { openContextMenu } from '../components/ContextMenu'
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  IconButton,
  Progress,
  Segmented,
  Select,
  Spinner,
  confirmDialog,
  toast,
} from '../components/primitives'

type KindFilter = 'all' | 'upload' | 'download'
type Density = 'compact' | 'comfortable'
type DatePreset = 'any' | 'today' | 'week' | 'month' | 'custom'

interface Row {
  id: string
  kind: 'upload' | 'download'
  name: string
  status: string
  active: boolean
  total: number
  done: number
  speed: number
  avgSpeed: number
  createdAt: number
  finishedAt?: number
  startedAt?: number
  source: string
  segmentCount: number
  error?: string
  note?: string
  localId?: string
  fileId?: string
  mode?: string
}

const SOURCE_META: Record<string, { label: string; tone: 'blue' | 'green' | 'neutral' }> = {
  webui: { label: 'WebUI', tone: 'neutral' },
  webdav: { label: 'WebDAV', tone: 'blue' },
  local: { label: 'VPS 本地', tone: 'green' },
  remote: { label: '离线下载', tone: 'neutral' },
  direct: { label: '直接下载', tone: 'neutral' },
  staged: { label: '服务器暂存', tone: 'green' },
  segments: { label: '分卷下载', tone: 'blue' },
  aliyunpan: { label: '阿里云盘', tone: 'blue' },
}

const DEFAULT_FILTER_SOURCES = ['webui', 'webdav', 'local', 'remote', 'staged']

const STATUS_LABEL: Record<string, string> = {
  pending: '排队中',
  running: '进行中',
  ready: '暂存完成',
  complete: '已完成',
  failed: '失败',
  cancelled: '已取消',
  expired: '已过期',
}

interface LiveSnapshot {
  done: number
  total: number
  speed: number
  at: number
}

const LIVE_SPEED_TTL = 5000
const RELOAD_INTERVAL = 1200
const ACTIVE_POLL_INTERVAL = 2000

function liveFromEvent(event: ServerEvent): { key: string; value: LiveSnapshot } | null {
  if (event.type === 'upload') {
    const data = event.data as { jobId?: string; uploaded?: number; total?: number; speed?: number }
    if (!data?.jobId) return null
    return {
      key: `upload:${data.jobId}`,
      value: { done: data.uploaded ?? 0, total: data.total ?? 0, speed: data.speed ?? 0, at: Date.now() },
    }
  }
  if (event.type === 'download') {
    const data = event.data as { jobId?: string; downloaded?: number; total?: number; speed?: number }
    if (!data?.jobId) return null
    return {
      key: `download:${data.jobId}`,
      value: { done: data.downloaded ?? 0, total: data.total ?? 0, speed: data.speed ?? 0, at: Date.now() },
    }
  }
  return null
}

function liveSpeed(snapshot?: LiveSnapshot): number {
  if (!snapshot) return 0
  return Date.now() - snapshot.at < LIVE_SPEED_TTL ? snapshot.speed : 0
}

function sourceMeta(source: string) {
  return SOURCE_META[source] ?? { label: source || 'WebUI', tone: 'blue' as const }
}

export function Transfers() {
  const { refreshTransferSummary } = useApp()
  const [local, setLocal] = useState<Transfer[]>([])
  const [localDownloads, setLocalDownloads] = useState<LocalDownload[]>([])
  const [remote, setRemote] = useState<TransferRow[]>([])
  const [serverSummary, setServerSummary] = useState<TransferSummary | null>(null)
  const [serverSources, setServerSources] = useState<string[]>([])
  const [live, setLive] = useState<Map<string, LiveSnapshot>>(() => new Map())
  const [loading, setLoading] = useState(true)

  const [kind, setKind] = useState<KindFilter>('all')
  const [statuses, setStatuses] = useState<Set<string>>(new Set())
  const [sources, setSources] = useState<Set<string>>(new Set())
  const [datePreset, setDatePreset] = useState<DatePreset>('any')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [search, setSearch] = useState('')
  const [density, setDensity] = useState<Density>(
    () => (localStorage.getItem('tdrive.transferDensity') as Density) || 'comfortable',
  )
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  useEffect(() => uploads.subscribe(setLocal), [])
  useEffect(() => downloads.subscribe(setLocalDownloads), [])

  const range = useMemo(
    () => dateRange(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  )

  const reload = useCallback(async () => {
    try {
      const result = await api.transfers({
        kind: kind === 'all' ? undefined : kind,
        status: [...statuses],
        source: [...sources],
        from: range.from,
        to: range.to,
        q: search.trim() || undefined,
        limit: 400,
      })
      setRemote(result.transfers)
      if (result.summary) setServerSummary(result.summary)
      if (result.sources) setServerSources(result.sources)
      setLive((prev) => {
        if (prev.size === 0) return prev
        const alive = new Set(result.transfers.map((row) => `${row.kind}:${row.id}`))
        const next = new Map([...prev].filter(([key]) => alive.has(key)))
        return next.size === prev.size ? prev : next
      })
    } catch {
      /* keep previous list on transient network error */
    } finally {
      setLoading(false)
    }
  }, [kind, range.from, range.to, search, sources, statuses])

  useEffect(() => {
    void reload()
  }, [reload])

  const reloadRef = useRef(reload)
  reloadRef.current = reload

  useEffect(() => {
    let timer: number | undefined
    const scheduleReload = () => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        void reloadRef.current()
      }, RELOAD_INTERVAL)
    }

    const unsubscribe = events.subscribe((event) => {
      const update = liveFromEvent(event)
      if (!update) return
      setLive((prev) => {
        const next = new Map(prev)
        const previous = next.get(update.key)
        next.set(update.key, {
          ...update.value,
          done: Math.max(update.value.done, previous?.done ?? 0),
        })
        return next
      })
      scheduleReload()
    })

    return () => {
      unsubscribe()
      window.clearTimeout(timer)
    }
  }, [])

  const setDensityMode = (next: Density) => {
    setDensity(next)
    localStorage.setItem('tdrive.transferDensity', next)
  }

  const rows = useMemo(
    () => mergeRows(local, localDownloads, remote, live),
    [local, localDownloads, remote, live],
  )

  const hasActive = rows.some((row) => row.active) || (serverSummary?.activeCount ?? 0) > 0

  useEffect(() => {
    if (!hasActive) return
    const timer = window.setInterval(() => void reloadRef.current(), ACTIVE_POLL_INTERVAL)
    return () => window.clearInterval(timer)
  }, [hasActive])

  // Client-side filter ensures local browser rows agree with server-filtered rows.
  const visible = useMemo(() => {
    return rows.filter((row) => {
      if (kind !== 'all' && row.kind !== kind) return false
      if (statuses.size > 0 && !statuses.has(normalizeStatus(row.status))) return false
      if (sources.size > 0 && !sources.has(row.source)) return false
      if (range.from && row.createdAt < range.from) return false
      if (range.to && row.createdAt > range.to) return false
      if (search.trim() && !row.name.toLowerCase().includes(search.trim().toLowerCase())) return false
      return true
    })
  }, [kind, range.from, range.to, rows, search, sources, statuses])

  // Unfiltered server summary combined with live browser-driven speeds so header
  // pills stay truthful even when viewing a filtered subset like "失败".
  const stats = useMemo(() => {
    const localUpActive = local.filter((t) => t.state === 'uploading' || t.state === 'queued')
    const localDownActive = localDownloads.filter((d) =>
      ['queued', 'preparing', 'downloading', 'merging'].includes(d.state),
    )
    const localUpSpeed = localUpActive.reduce((sum, t) => sum + (t.speed ?? 0), 0)
    const localDownSpeed = localDownActive.reduce((sum, d) => sum + (d.speed ?? 0), 0)

    const liveRowUp = rows.filter((r) => r.active && r.kind === 'upload').reduce((sum, r) => sum + r.speed, 0)
    const liveRowDown = rows.filter((r) => r.active && r.kind === 'download').reduce((sum, r) => sum + r.speed, 0)

    const active = Math.max(
      serverSummary?.activeCount ?? 0,
      localUpActive.length + localDownActive.length,
    )
    const upSpeed = Math.max(serverSummary?.uploadSpeed ?? 0, localUpSpeed, liveRowUp)
    const downSpeed = Math.max(serverSummary?.downloadSpeed ?? 0, localDownSpeed, liveRowDown)

    if (serverSummary) {
      return {
        active,
        upSpeed,
        downSpeed,
        doneToday: serverSummary.completedToday,
        bytesToday: serverSummary.bytesToday,
        totalFinished: serverSummary.totalFinished,
      }
    }

    const todayStart = startOfDay(Date.now())
    const doneToday = rows.filter((r) => !r.active && (r.finishedAt ?? r.createdAt) >= todayStart)
    return {
      active: rows.filter((r) => r.active).length,
      upSpeed: liveRowUp,
      downSpeed: liveRowDown,
      doneToday: doneToday.length,
      bytesToday: doneToday.reduce((sum, r) => sum + r.total, 0),
      totalFinished: rows.filter((r) => !r.active).length,
    }
  }, [local, localDownloads, rows, serverSummary])

  // Combine standard source chips with any extra plugin sources discovered by the server.
  const sourceChips = useMemo(() => {
    const ordered = [...DEFAULT_FILTER_SOURCES]
    for (const s of serverSources) {
      if (!ordered.includes(s) && s !== 'direct' && s !== 'segments') {
        ordered.push(s)
      }
    }
    return ordered
  }, [serverSources])

  const finished = visible.filter((r) => !r.active)
  const selectedRows = visible.filter((r) => selected.has(r.id))

  const toggleFilter = (set: Set<string>, apply: (next: Set<string>) => void, value: string) => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    apply(next)
    setSelected(new Set())
  }

  const deleteSelected = async () => {
    const removable = selectedRows.filter((r) => !r.active)
    if (removable.length === 0) {
      toast('选中的传输任务仍在进行，请先取消再删除', 'info')
      return
    }
    const ok = await confirmDialog({
      title: `删除 ${removable.length} 条传输记录？`,
      description: '服务器上的对应暂存文件将一并清除，网盘中已完成上传的文件不受影响。',
      confirmLabel: '删除',
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteTransfers({ ids: removable.map((r) => r.id) })
      toast(`已删除 ${removable.length} 条记录`, 'success')
      setSelected(new Set())
      uploads.clearFinished()
      downloads.clearFinished()
      await Promise.all([reload(), refreshTransferSummary()])
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const clearFinished = async (scope: 'filtered' | 'all') => {
    const ok = await confirmDialog({
      title: scope === 'all' ? '清空全部已结束记录？' : `清除当前筛选出的 ${finished.length} 条记录？`,
      description: '对应的服务器暂存文件将一并释放，网盘内已保存的文件不受影响。',
      confirmLabel: scope === 'all' ? '清空全部' : '清除',
      danger: true,
    })
    if (!ok) return
    try {
      const result = await api.deleteTransfers(
        scope === 'all' ? {} : { ids: finished.map((r) => r.id) },
      )
      toast(`已清除 ${result.removed} 条记录`, 'success')
      uploads.clearFinished()
      downloads.clearFinished()
      setSelected(new Set())
      await Promise.all([reload(), refreshTransferSummary()])
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const removeOne = async (row: Row) => {
    try {
      if (row.localId) {
        uploads.clearFinished()
        downloads.clearFinished()
      }
      await api.deleteTransfer(row.kind, row.id)
      await Promise.all([reload(), refreshTransferSummary()])
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const cancel = async (row: Row) => {
    try {
      if (row.kind === 'upload') {
        if (row.localId) await uploads.cancel(row.localId)
        else await api.cancelUpload(row.id)
      } else {
        if (row.localId) downloads.cancel(row.localId)
        else await api.cancelDownload(row.id)
      }
      await Promise.all([reload(), refreshTransferSummary()])
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const filtersActive =
    kind !== 'all' || statuses.size > 0 || sources.size > 0 || datePreset !== 'any' || search.trim() !== ''

  const resetFilters = () => {
    setKind('all')
    setStatuses(new Set())
    setSources(new Set())
    setDatePreset('any')
    setCustomFrom('')
    setCustomTo('')
    setSearch('')
  }

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openRowMenu = (row: Row, position: { x: number; y: number }) => {
    openContextMenu(
      position,
      [
        {
          id: 'toggle-detail',
          label: expanded.has(row.id) ? '收起详情' : '查看详情',
          icon: <ChevronDown size={15} />,
          onSelect: () => toggleExpand(row.id),
        },
        {
          id: 'copy-name',
          label: '复制文件名',
          icon: <ClipboardCopy size={15} />,
          onSelect: () =>
            void copyText(row.name).then((ok) =>
              toast(ok ? '文件名已复制' : COPY_FAILED, ok ? 'success' : 'error'),
            ),
        },
        {
          id: 'cancel',
          label: '取消传输',
          icon: <Ban size={15} />,
          separated: true,
          danger: true,
          hidden: !row.active,
          onSelect: () => void cancel(row),
        },
        {
          id: 'delete',
          label: '删除记录',
          icon: <Trash2 size={15} />,
          separated: true,
          danger: true,
          hidden: row.active,
          onSelect: () => void removeOne(row),
        },
      ],
      row.name,
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--surface)]">
      {/* Header + Filter Controls */}
      <header className="shrink-0 border-b border-[var(--line)] bg-[var(--surface)] px-4 pb-3.5 pt-4 sm:px-7">
        <div className="mx-auto w-full max-w-6xl space-y-3.5">
          {/* Top Row: Title, Summary Pills, Pill Search, Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[22px] font-normal tracking-tight text-[var(--ink)]">传输活动</h1>
            <SummaryBar {...stats} />

            <div className="ml-auto flex w-full items-center gap-1.5 sm:w-auto">
              <div className="relative flex-1 sm:w-60 sm:flex-none">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--faint)]"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="在传输记录中搜索"
                  className="search-pill"
                />
              </div>
              <IconButton
                label={density === 'compact' ? '切换为舒适密度' : '切换为紧凑密度'}
                onClick={() => setDensityMode(density === 'compact' ? 'comfortable' : 'compact')}
              >
                {density === 'compact' ? <Rows3 size={16} /> : <Rows2 size={16} />}
              </IconButton>
              <IconButton label="刷新" onClick={() => void reload()}>
                <RotateCw size={16} />
              </IconButton>
            </div>
          </div>

          {/* Filter Chips Row */}
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={kind}
              onChange={(next) => {
                setKind(next)
                setSelected(new Set())
              }}
              options={[
                { value: 'all', label: '全部' },
                { value: 'upload', label: '上传' },
                { value: 'download', label: '下载' },
              ]}
            />

            <div className="hidden h-5 w-px bg-[var(--line)] sm:block" />

            {(['running', 'complete', 'failed', 'cancelled'] as const).map((status) => (
              <Chip
                key={status}
                active={statuses.has(status)}
                onClick={() => toggleFilter(statuses, setStatuses, status)}
              >
                {STATUS_LABEL[status]}
              </Chip>
            ))}

            <div className="hidden h-5 w-px bg-[var(--line)] sm:block" />

            {sourceChips.map((key) => {
              const meta = sourceMeta(key)
              return (
                <Chip
                  key={key}
                  active={sources.has(key)}
                  onClick={() => toggleFilter(sources, setSources, key)}
                >
                  {meta.label}
                </Chip>
              )
            })}

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Select
                className="!h-[30px] !w-auto !rounded-lg !px-2.5 !py-0 text-xs"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DatePreset)}
              >
                <option value="any">全部时间</option>
                <option value="today">今天</option>
                <option value="week">近 7 天</option>
                <option value="month">近 30 天</option>
                <option value="custom">自定义…</option>
              </Select>

              {datePreset === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="input !h-[30px] !w-auto !py-0 text-xs"
                  />
                  <span className="text-xs text-[var(--faint)]">至</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="input !h-[30px] !w-auto !py-0 text-xs"
                  />
                </div>
              )}

              {filtersActive && (
                <IconButton label="清除筛选" onClick={resetFilters} className="!size-7.5">
                  <X size={15} />
                </IconButton>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Transfer List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-7">
        <div className="mx-auto w-full max-w-6xl">
          {/* Batch Selection / Clear Bar */}
          {(selected.size > 0 || finished.length > 0 || stats.totalFinished > 0) && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
              {selected.size > 0 ? (
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[var(--primary)]">已选 {selected.size} 条</span>
                  <Button variant="danger" size="sm" icon={<Trash2 size={13} />} onClick={() => void deleteSelected()}>
                    删除所选
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                    取消选择
                  </Button>
                </div>
              ) : (
                <>
                  <span className="text-[var(--faint)]">
                    共 {visible.length} 条记录
                    {finished.length > 0 ? ` · ${finished.length} 条已结束` : ''}
                  </span>
                  <div className="flex items-center gap-3">
                    {finished.length > 0 && filtersActive && (
                      <button
                        type="button"
                        onClick={() => void clearFinished('filtered')}
                        className="cursor-pointer font-medium text-[var(--primary)] hover:underline"
                      >
                        清除当前筛选
                      </button>
                    )}
                    {(stats.totalFinished > 0 || finished.length > 0) && (
                      <button
                        type="button"
                        onClick={() => void clearFinished('all')}
                        className="cursor-pointer font-medium text-[var(--color-danger)] hover:underline"
                      >
                        清空全部记录
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-20">
              <Spinner />
            </div>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={<Inbox size={28} />}
              title={filtersActive ? '无符合条件的传输任务' : '暂无传输记录'}
              description={
                filtersActive
                  ? '尝试调整或清除筛选条件以查看全部记录。'
                  : '文件上传、下载、VPS 本地写入与离线下载进度均在此展示。'
              }
              action={
                filtersActive ? (
                  <Button variant="tonal" onClick={resetFilters}>
                    清除筛选
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
              <div className="divide-y divide-[var(--line)]">
                {visible.map((row) => (
                  <TransferRowView
                    key={`${row.kind}:${row.id}`}
                    row={row}
                    density={density}
                    selected={selected.has(row.id)}
                    expanded={expanded.has(row.id)}
                    onToggleSelect={() =>
                      setSelected((prev) => {
                        const next = new Set(prev)
                        if (next.has(row.id)) next.delete(row.id)
                        else next.add(row.id)
                        return next
                      })
                    }
                    onToggleExpand={() => toggleExpand(row.id)}
                    onCancel={() => void cancel(row)}
                    onDelete={() => void removeOne(row)}
                    onContextMenu={(pos) => openRowMenu(row, pos)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function SummaryBar({
  active,
  upSpeed,
  downSpeed,
  doneToday,
  bytesToday,
}: {
  active: number
  upSpeed: number
  downSpeed: number
  doneToday: number
  bytesToday: number
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
      {active > 0 ? (
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--selected-soft)] px-3 font-medium text-[var(--primary)]">
          <span className="size-1.5 animate-pulse rounded-full bg-[var(--primary)]" />
          进行中 {active}
        </span>
      ) : (
        <span className="inline-flex h-7 items-center rounded-full bg-[var(--sunk)] px-3 text-[var(--faint)]">
          空闲
        </span>
      )}
      {upSpeed > 0 && (
        <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sunk)] px-3 text-[var(--muted)]">
          <UploadIcon size={12} className="text-[var(--primary)]" />
          {formatSpeed(upSpeed)}
        </span>
      )}
      {downSpeed > 0 && (
        <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sunk)] px-3 text-[var(--muted)]">
          <Download size={12} className="text-[var(--primary)]" />
          {formatSpeed(downSpeed)}
        </span>
      )}
      <span className="inline-flex h-7 items-center rounded-full bg-[var(--sunk)] px-3 text-[var(--muted)]">
        今日完成 {doneToday} 个 · {formatBytes(bytesToday)}
      </span>
    </div>
  )
}

function TransferRowView({
  row,
  density,
  selected,
  expanded,
  onToggleSelect,
  onToggleExpand,
  onCancel,
  onDelete,
  onContextMenu,
}: {
  row: Row
  density: Density
  selected: boolean
  expanded: boolean
  onToggleSelect: () => void
  onToggleExpand: () => void
  onCancel: () => void
  onDelete: () => void
  onContextMenu: (pos: { x: number; y: number }) => void
}) {
  const pct = row.total > 0 ? Math.min(100, (row.done / row.total) * 100) : 0
  const meta = sourceMeta(row.source)
  const normStatus = normalizeStatus(row.status)

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        onContextMenu({ x: e.clientX, y: e.clientY })
      }}
      className={clsx(
        'group relative transition-colors',
        density === 'compact' ? 'px-4 py-2.5' : 'px-4.5 py-3.5',
        selected
          ? 'bg-[var(--selected)]'
          : row.active
            ? 'bg-[var(--selected-soft)]/55'
            : 'hover:bg-[var(--sunk)]/65',
      )}
    >
      <div className="flex items-center gap-3">
        <Checkbox
          checked={selected}
          onChange={onToggleSelect}
          label={`选择 ${row.name}`}
          className={clsx(
            'transition-opacity sm:opacity-0 sm:group-hover:opacity-100',
            selected && 'sm:!opacity-100',
          )}
        />

        <StateIcon row={row} />

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleExpand}
            className="flex w-full cursor-pointer items-center gap-2 text-left"
          >
            <span className={clsx('truncate text-sm text-[var(--ink)]', row.active && 'font-medium')}>
              {row.name}
            </span>
            {row.segmentCount > 1 && (
              <span
                className="chip shrink-0 !bg-[var(--selected-soft)] !text-[var(--primary)]"
                title={`${row.segmentCount} 个分卷`}
              >
                <Layers size={10} />
                {row.segmentCount} 卷
              </span>
            )}
            <span className={clsx('chip hidden shrink-0 sm:inline-flex', toneClass(meta.tone))}>
              {meta.label}
            </span>
            {normStatus === 'failed' && (
              <span className="chip shrink-0 !bg-[var(--danger-soft)] !text-[var(--color-danger)]">
                失败
              </span>
            )}
          </button>

          {row.active && (
            <div className="mt-2 max-w-lg">
              <Progress value={pct} />
            </div>
          )}

          {row.error && !expanded && (
            <p className="mt-1 truncate text-xs text-[var(--color-danger)]">{row.error}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-4 text-xs tabular-nums">
          {row.active ? (
            <div className="text-right">
              <div className="font-medium text-[var(--primary)]">
                {row.speed > 0 ? `${formatSpeed(row.speed)} · ` : ''}
                {Math.round(pct)}%
              </div>
              <div className="mt-0.5 hidden text-[var(--faint)] sm:block">
                {formatBytes(row.done)} / {formatBytes(row.total)}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4 text-[var(--muted)]">
              {row.avgSpeed > 0 && (
                <span className="hidden text-[var(--faint)] sm:inline" title="平均速度">
                  均 {formatSpeed(row.avgSpeed)}
                </span>
              )}
              <span>{formatBytes(row.total)}</span>
              <span
                className="hidden min-w-16 text-right text-[var(--faint)] lg:inline"
                title={formatDateTime(row.createdAt)}
              >
                {formatDate(row.finishedAt ?? row.createdAt)}
              </span>
            </div>
          )}

          <div className="flex items-center gap-0.5">
            {row.active ? (
              <IconButton label="取消传输" onClick={onCancel} className="!size-8">
                <Ban size={15} />
              </IconButton>
            ) : (
              <IconButton
                label="删除记录"
                onClick={onDelete}
                className="!size-8 opacity-0 transition-opacity group-hover:opacity-100"
              >
                <Trash2 size={15} />
              </IconButton>
            )}
            <IconButton label={expanded ? '收起详情' : '展开详情'} onClick={onToggleExpand} className="!size-8">
              <ChevronDown
                size={15}
                className={clsx('transition-transform duration-150', expanded && 'rotate-180')}
              />
            </IconButton>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 ml-0 space-y-2 rounded-xl bg-[var(--sunk)] px-4 py-3 text-xs sm:ml-14">
          {row.error && <p className="text-[var(--color-danger)]">{row.error}</p>}
          {row.note && <p className="text-[var(--muted)]">{row.note}</p>}
          <dl className="grid gap-x-6 gap-y-2 tabular-nums sm:grid-cols-3">
            <Detail label="传输来源" value={meta.label} />
            <Detail
              label="当前状态"
              value={STATUS_LABEL[normStatus] ?? row.status}
              tone={normStatus === 'complete' || normStatus === 'ready' ? 'success' : normStatus === 'failed' ? 'danger' : undefined}
            />
            <Detail label="平均速度" value={row.avgSpeed > 0 ? formatSpeed(row.avgSpeed) : '—'} />
            <Detail label="开始时间" value={row.startedAt ? formatDateTime(row.startedAt) : '—'} />
            <Detail label="总计用时" value={elapsedLabel(row)} />
            <Detail label="创建时间" value={formatDateTime(row.createdAt)} />
          </dl>
        </div>
      )}
    </div>
  )
}

function Detail({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: 'success' | 'danger'
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-[var(--faint)]">{label}</dt>
      <dd
        className={clsx(
          'truncate font-medium',
          tone === 'success'
            ? 'text-[var(--color-success)]'
            : tone === 'danger'
              ? 'text-[var(--color-danger)]'
              : 'text-[var(--ink)]',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function elapsedLabel(row: Row): string {
  if (!row.startedAt) return '—'
  const until = row.finishedAt ?? (row.active ? Date.now() : undefined)
  if (!until || until <= row.startedAt) return '—'
  return formatDuration((until - row.startedAt) / 1000) || '不到 1 秒'
}

function StateIcon({ row }: { row: Row }) {
  const status = normalizeStatus(row.status)
  if (status === 'complete' || status === 'ready') {
    return (
      <span className="flex size-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--color-success)]">
        <Check size={16} strokeWidth={2.3} />
      </span>
    )
  }
  if (status === 'failed') {
    return (
      <span className="flex size-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--color-danger)]">
        <AlertTriangle size={15} />
      </span>
    )
  }
  if (status === 'cancelled' || status === 'expired') {
    return (
      <span className="flex size-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--sunk)] text-[var(--faint)]">
        <Ban size={15} />
      </span>
    )
  }

  const Icon =
    row.kind === 'download'
      ? row.mode === 'staged'
        ? Server
        : row.mode === 'webdav'
          ? Link2
          : Download
      : row.source === 'remote'
        ? CloudDownload
        : row.source === 'local'
          ? HardDrive
          : row.source === 'webdav'
            ? Link2
            : UploadIcon

  return (
    <span className="flex size-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--selected-soft)] text-[var(--primary)]">
      <Icon size={16} />
    </span>
  )
}

function toneClass(tone: 'blue' | 'green' | 'neutral'): string {
  switch (tone) {
    case 'blue':
      return '!bg-[var(--selected-soft)] !text-[var(--primary)]'
    case 'green':
      return '!bg-[var(--success-soft)] !text-[var(--color-success)]'
    default:
      return '!bg-[var(--sunk)] !text-[var(--muted)]'
  }
}

function normalizeStatus(status: string): string {
  if (
    status === 'pending' ||
    status === 'uploading' ||
    status === 'downloading' ||
    status === 'preparing' ||
    status === 'merging'
  ) {
    return 'running'
  }
  if (status === 'ready') return 'complete'
  if (status === 'expired') return 'cancelled'
  return status
}

function mergeRows(
  localUploads: Transfer[],
  localDownloads: LocalDownload[],
  remote: TransferRow[],
  live: Map<string, LiveSnapshot>,
): Row[] {
  const rows = new Map<string, Row>()

  for (const row of remote) {
    const key = `${row.kind}:${row.id}`
    const snapshot = live.get(key)

    if (row.kind === 'upload') {
      const job = row.upload
      const status = row.status
      const active = row.active ?? (status === 'running' || status === 'pending')
      rows.set(key, {
        id: row.id,
        kind: 'upload',
        name: row.name,
        status,
        active,
        total: Math.max(row.totalSize ?? job?.totalSize ?? 0, snapshot?.total ?? 0),
        done: Math.max(row.doneBytes ?? job?.uploadedBytes ?? 0, snapshot?.done ?? 0),
        speed: liveSpeed(snapshot) || row.speed || job?.speed || 0,
        avgSpeed: row.avgSpeed ?? job?.avgSpeed ?? 0,
        createdAt:
          typeof row.createdAt === 'number'
            ? row.createdAt
            : Date.parse(String(job?.createdAt ?? 0)),
        startedAt: row.startedAt ?? job?.startedAt,
        finishedAt: row.finishedAt ?? job?.finishedAt,
        source: row.source ?? job?.source ?? 'webui',
        segmentCount: row.segmentCount ?? job?.segmentCount ?? 0,
        error: row.error ?? job?.error,
        fileId: row.fileId ?? job?.fileId,
      })
    } else {
      const job = row.download
      const status = row.status
      const active = row.active ?? (status === 'running' || status === 'pending')
      rows.set(key, {
        id: row.id,
        kind: 'download',
        name: row.name,
        status,
        active,
        total: Math.max(row.totalSize ?? job?.totalSize ?? 0, snapshot?.total ?? 0),
        done: Math.max(row.doneBytes ?? job?.downloadedBytes ?? 0, snapshot?.done ?? 0),
        speed: liveSpeed(snapshot) || row.speed || job?.speed || 0,
        avgSpeed: row.avgSpeed ?? job?.avgSpeed ?? 0,
        createdAt: row.createdAt,
        startedAt: row.startedAt ?? job?.startedAt,
        finishedAt: row.finishedAt ?? job?.finishedAt,
        source: row.source ?? job?.mode ?? 'direct',
        segmentCount: row.segmentCount ?? job?.segmentCount ?? 0,
        error: row.error ?? job?.error,
        fileId: row.fileId ?? job?.fileId,
        mode: row.mode ?? job?.mode,
      })
    }
  }

  for (const transfer of localUploads) {
    const key = `upload:${transfer.id}`
    const existing = rows.get(key)
    rows.set(key, {
      id: transfer.id,
      kind: 'upload',
      name: transfer.name,
      status: transfer.state === 'uploading' ? 'running' : transfer.state,
      active: transfer.state === 'uploading' || transfer.state === 'queued',
      total: transfer.size,
      done: Math.max(transfer.uploaded, existing?.done ?? 0),
      speed: transfer.speed ?? existing?.speed ?? 0,
      avgSpeed: existing?.avgSpeed ?? 0,
      createdAt: existing?.createdAt ?? Date.now(),
      startedAt: existing?.startedAt,
      finishedAt: existing?.finishedAt,
      source: existing?.source ?? 'webui',
      segmentCount: transfer.segmentCount || existing?.segmentCount || 0,
      error: transfer.error,
      localId: transfer.id,
    })
  }

  for (const download of localDownloads) {
    const key = download.jobId ? `download:${download.jobId}` : `download:${download.id}`
    const existing = rows.get(key)
    rows.set(key, {
      id: download.jobId ?? download.id,
      kind: 'download',
      name: download.name,
      status:
        download.state === 'downloading' ||
        download.state === 'preparing' ||
        download.state === 'merging'
          ? 'running'
          : download.state,
      active: ['queued', 'preparing', 'downloading', 'merging'].includes(download.state),
      total: download.size,
      done: Math.max(download.received, existing?.done ?? 0),
      speed: download.speed || existing?.speed || 0,
      avgSpeed:
        download.finishedAt && download.startedAt && download.finishedAt > download.startedAt
          ? (download.size / (download.finishedAt - download.startedAt)) * 1000
          : (existing?.avgSpeed ?? 0),
      createdAt: download.startedAt,
      startedAt: download.startedAt,
      finishedAt: download.finishedAt,
      source: download.mode,
      segmentCount: existing?.segmentCount ?? 0,
      error: download.error,
      note: download.note,
      localId: download.id,
      fileId: download.fileId,
      mode: download.mode,
    })
  }

  return [...rows.values()].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1
    return b.createdAt - a.createdAt
  })
}

function startOfDay(ms: number): number {
  const date = new Date(ms)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function dateRange(preset: DatePreset, from: string, to: string): { from?: number; to?: number } {
  const now = Date.now()
  switch (preset) {
    case 'today':
      return { from: startOfDay(now) }
    case 'week':
      return { from: startOfDay(now - 6 * 86_400_000) }
    case 'month':
      return { from: startOfDay(now - 29 * 86_400_000) }
    case 'custom': {
      const parsedFrom = from ? new Date(`${from}T00:00:00`).getTime() : undefined
      const parsedTo = to ? new Date(`${to}T23:59:59.999`).getTime() : undefined
      return { from: parsedFrom, to: parsedTo }
    }
    default:
      return {}
  }
}

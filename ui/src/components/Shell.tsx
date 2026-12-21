import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  ArrowUpDown,
  Blocks,
  ChevronRight,
  CloudDownload,
  FolderOpen,
  FolderPlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings as Cog,
  Sun,
  Upload,
} from 'lucide-react'
import { api, can, uiRoute, type Entry } from '../lib/api'
import { events } from '../lib/events'
import { formatBytes } from '../lib/format'
import { useApp, type QuickFileAction } from '../app/context'
import { uploads, type Transfer } from '../lib/uploads'
import { downloads, type LocalDownload } from '../lib/downloads'
import { openAnchorMenu, type MenuItem } from './ContextMenu'
import { BrandMark, EntryIcon, Logo } from './icons'

export type Nav = 'files' | 'transfers' | 'settings' | 'plugins' | `plugin:${string}`

interface NavItem {
  id: Nav
  label: string
  icon: typeof FolderOpen
  href: string
}

const NAV: NavItem[] = [
  { id: 'files', label: '文件', icon: FolderOpen, href: '/files' },
  { id: 'transfers', label: '传输', icon: ArrowUpDown, href: '/transfers' },
  { id: 'settings', label: '设置', icon: Cog, href: '/settings' },
]

const PLUGIN_TAB: NavItem = { id: 'plugins', label: '插件', icon: Blocks, href: '/plugin' }
const MOBILE_NAV: NavItem[] = [...NAV, PLUGIN_TAB]

export function Shell({
  active,
  path,
  filesHref = '/files',
  onNavigate,
  children,
}: {
  active: Nav
  path: string
  filesHref?: string
  onNavigate: (to: string) => void
  children: ReactNode
}) {
  const { theme, toggleTheme, plugins, status, user, stats, transferSummary, requestFileAction } =
    useApp()
  const [localUploads, setLocalUploads] = useState<Transfer[]>([])
  const [localDownloads, setLocalDownloads] = useState<LocalDownload[]>([])
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('tdrive.sidebarCollapsed') === 'true'
    } catch {
      return false
    }
  })

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('tdrive.sidebarCollapsed', String(next))
      } catch {
        /* private browsing */
      }
      return next
    })
  }

  useEffect(() => uploads.subscribe(setLocalUploads), [])
  useEffect(() => downloads.subscribe(setLocalDownloads), [])

  const localActiveUploads = localUploads.filter(
    (t) => t.state === 'uploading' || t.state === 'queued',
  ).length
  const localActiveDownloads = localDownloads.filter((d) =>
    ['queued', 'preparing', 'downloading', 'merging'].includes(d.state),
  ).length
  const busy = Math.max(
    transferSummary?.activeCount ?? 0,
    localActiveUploads + localActiveDownloads,
  )

  const openable = plugins.filter((plugin) => plugin.enabled && uiRoute(plugin) !== null)

  const canUpload = can(user, 'upload')
  const canMkdir = can(user, 'mkdir')
  const canRemote = can(user, 'remoteFetch')
  const hasQuickCreate = canUpload || canMkdir || canRemote

  const triggerQuickAction = (action: QuickFileAction) => {
    if (active !== 'files') onNavigate(filesHref)
    requestFileAction(action)
  }

  const openCreateMenu = (anchor: HTMLElement) => {
    const items: MenuItem[] = [
      {
        id: 'fab-upload',
        label: '上传文件',
        icon: <Upload size={16} />,
        onSelect: () => triggerQuickAction('upload'),
        hidden: !canUpload,
      },
      {
        id: 'fab-mkdir',
        label: '新建目录',
        icon: <FolderPlus size={16} />,
        onSelect: () => triggerQuickAction('mkdir'),
        hidden: !canMkdir,
      },
      {
        id: 'fab-remote',
        label: '离线下载',
        icon: <CloudDownload size={16} />,
        separated: true,
        onSelect: () => triggerQuickAction('remote'),
        hidden: !canRemote,
      },
    ]
    openAnchorMenu(anchor, items, { align: 'left' })
  }

  // Storage footer values: user quota if explicitly capped, otherwise live drive totals.
  const quotaSet = (user?.quotaBytes ?? 0) > 0
  const usedBytes = quotaSet ? (user?.usedBytes ?? 0) : (stats?.totalBytes ?? user?.usedBytes ?? 0)
  const fileCount = quotaSet ? (user?.fileCount ?? 0) : (stats?.files ?? user?.fileCount ?? 0)
  const quotaPct = quotaSet ? Math.min(100, (usedBytes / (user?.quotaBytes || 1)) * 100) : 0

  const tgState = status?.telegram.state
  const tgDotClass =
    tgState === 'ready'
      ? 'bg-[var(--color-success)]'
      : tgState === 'error'
        ? 'bg-[var(--color-danger)]'
        : tgState === 'connecting'
          ? 'bg-[var(--primary)] animate-pulse'
          : tgState === 'unauthorized'
            ? 'bg-[var(--color-warn)]'
            : 'bg-[var(--faint)]'
  const tgLabel =
    tgState === 'ready'
      ? 'Telegram 已连接'
      : tgState === 'connecting'
        ? '正在连接…'
        : tgState === 'unauthorized'
          ? 'Telegram 未登录'
          : tgState === 'error'
            ? '连接异常'
            : '未配置存储'

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[var(--shell)]">
      {/* Desktop Google Drive Shell Sidebar */}
      <aside
        className={clsx(
          'hidden shrink-0 flex-col bg-[var(--shell)] pb-3 transition-[width] duration-150 md:flex',
          collapsed ? 'w-[68px] px-2' : 'w-[244px] px-3',
        )}
      >
        {/* Brand Row */}
        <div
          className={clsx(
            'flex h-[60px] shrink-0 items-center',
            collapsed ? 'justify-center' : 'justify-between pl-2 pr-1',
          )}
        >
          {collapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="展开侧边栏"
              title="展开侧边栏"
              className="flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--hover)]"
            >
              <BrandMark size={26} />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate(filesHref)}
                className="cursor-pointer text-left"
              >
                <Logo />
              </button>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="收起侧边栏"
                title="收起侧边栏"
                className="flex size-8.5 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <PanelLeftClose size={17} />
              </button>
            </>
          )}
        </div>

        {/* Iconic Google Drive Floating "+ 新建 / 上传" Button */}
        {hasQuickCreate && (
          <div className={clsx('mb-3.5', collapsed ? 'flex justify-center' : 'pl-1')}>
            <button
              type="button"
              onClick={(e) => openCreateMenu(e.currentTarget)}
              title={collapsed ? '新建 / 上传' : undefined}
              aria-label="新建或上传"
              className={clsx(
                'drive-fab',
                collapsed && '!size-12 !justify-center !p-0',
              )}
            >
              <Plus size={20} strokeWidth={2.2} />
              {!collapsed && <span>新建 / 上传</span>}
            </button>
          </div>
        )}

        {/* Primary Pill Navigation */}
        <nav className="space-y-0.5">
          {NAV.map((item) => {
            const isSelected = active === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id === 'files' ? filesHref : item.href)}
                title={collapsed ? item.label : undefined}
                data-active={isSelected ? 'true' : 'false'}
                className={clsx(
                  'nav-pill w-full',
                  collapsed ? '!justify-center !px-0' : 'justify-start',
                )}
              >
                <span className="relative flex shrink-0 items-center">
                  <item.icon size={18} strokeWidth={isSelected ? 2.1 : 1.8} />
                  {collapsed && item.id === 'transfers' && busy > 0 && (
                    <span className="absolute -right-1 -top-1 size-2 rounded-full bg-[var(--primary)]" />
                  )}
                </span>
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && item.id === 'transfers' && busy > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--primary)] px-1.5 text-[11px] font-medium tabular-nums text-[var(--on-primary)]">
                    {busy}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Installed UI Plugins */}
        {openable.length > 0 && (
          <div className="mt-2.5 border-t border-[var(--line)] pt-2.5">
            {!collapsed && (
              <div className="px-3.5 pb-1.5 text-[11px] font-medium tracking-wide text-[var(--faint)]">
                插件
              </div>
            )}
            <nav className="space-y-0.5">
              {openable.map((plugin) => {
                const isSelected = active === `plugin:${plugin.id}`
                return (
                  <button
                    key={plugin.id}
                    type="button"
                    onClick={() => onNavigate(`/plugin/${encodeURIComponent(plugin.id)}`)}
                    title={collapsed ? plugin.manifest.name : undefined}
                    data-active={isSelected ? 'true' : 'false'}
                    className={clsx(
                      'nav-pill w-full',
                      collapsed ? '!justify-center !px-0' : 'justify-start',
                    )}
                  >
                    <Blocks size={17} strokeWidth={isSelected ? 2.1 : 1.8} className="shrink-0" />
                    {!collapsed && <span className="truncate">{plugin.manifest.name}</span>}
                  </button>
                )
              })}
            </nav>
          </div>
        )}

        {/* Directory Tree */}
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pb-2">
          {!collapsed && <FolderTree currentPath={path} onNavigate={onNavigate} />}
        </div>

        {/* Bottom Storage Status + Theme Switcher */}
        <div className="space-y-2.5 border-t border-[var(--line)] pt-2.5">
          {!collapsed && (
            <button
              type="button"
              onClick={() => onNavigate('/settings')}
              className="w-full cursor-pointer rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--hover)]"
              title="查看存储与连接设置"
            >
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  <span className={clsx('size-2 shrink-0 rounded-full', tgDotClass)} />
                  <span className="truncate">{tgLabel}</span>
                </span>
                {status?.telegram.dc ? (
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--faint)]">
                    DC{status.telegram.dc}
                  </span>
                ) : null}
              </div>
              {quotaSet && (
                <div className="my-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--line)]">
                  <div
                    className={clsx(
                      'h-full rounded-full transition-[width] duration-300',
                      quotaPct >= 90 ? 'bg-[var(--color-danger)]' : 'bg-[var(--primary)]',
                    )}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              )}
              <div
                className={clsx(
                  'flex items-center justify-between text-[11px] tabular-nums text-[var(--faint)]',
                  !quotaSet && 'mt-1.5',
                )}
              >
                <span>
                  {quotaSet
                    ? `${formatBytes(usedBytes)} / ${formatBytes(user?.quotaBytes ?? 0)}`
                    : `已存 ${formatBytes(usedBytes)}`}
                </span>
                <span>{fileCount.toLocaleString()} 个文件</span>
              </div>
            </button>
          )}

          <div className={clsx('flex items-center gap-1', collapsed && 'flex-col')}>
            {collapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="展开侧边栏"
                title="展开侧边栏"
                className="flex size-9 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <PanelLeftOpen size={17} />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              className={clsx(
                'flex cursor-pointer items-center rounded-full text-xs text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]',
                collapsed
                  ? 'size-9 justify-center'
                  : 'w-full justify-between bg-[var(--sunk)] px-3 py-2',
              )}
            >
              <span className="flex items-center gap-2">
                {theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
                {!collapsed && (theme === 'dark' ? '深色外观' : '浅色外观')}
              </span>
              {!collapsed && <span className="text-[11px] text-[var(--faint)]">切换</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace Sheet (Signature Google Drive Rounded Surface) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:py-2.5 md:pr-3">
        <main className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--surface)] pb-16 md:rounded-[16px] md:border md:border-[var(--line)] md:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Material 3 Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--line)] bg-[var(--shell)]/95 backdrop-blur pb-safe md:hidden">
        {MOBILE_NAV.map((item) => {
          const selected =
            item.id === 'plugins'
              ? active === 'plugins' || active.startsWith('plugin:')
              : active === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id === 'files' ? filesHref : item.href)}
              className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors"
            >
              <span
                className={clsx(
                  'relative flex h-7 w-14 items-center justify-center rounded-full transition-colors',
                  selected
                    ? 'bg-[var(--nav-active)] text-[var(--on-nav-active)]'
                    : 'text-[var(--muted)]',
                )}
              >
                <item.icon size={18} strokeWidth={selected ? 2.1 : 1.8} />
                {item.id === 'transfers' && busy > 0 && (
                  <span className="absolute right-2.5 top-1 size-2 rounded-full bg-[var(--primary)]" />
                )}
              </span>
              <span className={selected ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}>
                {item.label}
              </span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}

function FolderTree({
  currentPath,
  onNavigate,
}: {
  currentPath: string
  onNavigate: (to: string) => void
}) {
  return (
    <div>
      <div className="px-3.5 pb-1.5 text-[11px] font-medium tracking-wide text-[var(--faint)]">
        目录
      </div>
      <TreeNode path="/" depth={0} currentPath={currentPath} onNavigate={onNavigate} defaultOpen />
    </div>
  )
}

function TreeNode({
  path,
  depth,
  currentPath,
  onNavigate,
  defaultOpen = false,
}: {
  path: string
  depth: number
  currentPath: string
  onNavigate: (to: string) => void
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [children, setChildren] = useState<Entry[] | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const load = () =>
      void api
        .list(path)
        .then((r) => {
          if (!cancelled) setChildren(r.entries.filter((e) => e.isDir))
        })
        .catch(() => {})
    load()
    return events.subscribe((event) => {
      if (event.type === 'tree') load()
    })
  }, [open, path])

  const name = path === '/' ? '全部文件' : path.slice(path.lastIndexOf('/') + 1)
  const selected = currentPath === path
  const isAncestor = path !== '/' && currentPath.startsWith(path + '/')

  return (
    <div>
      <div
        className={clsx(
          'flex h-8 cursor-pointer items-center gap-1.5 rounded-full pr-2.5 text-[13px] transition-colors select-none',
          selected
            ? 'bg-[var(--selected-soft)] font-medium text-[var(--primary)]'
            : isAncestor
              ? 'font-medium text-[var(--ink)] hover:bg-[var(--hover)]'
              : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]',
        )}
        style={{ paddingLeft: `${0.5 + depth * 0.85}rem` }}
        onClick={() => onNavigate(`/files${path === '/' ? '' : path}`)}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setOpen((v) => !v)
          }}
          aria-label={open ? '折叠' : '展开'}
          className="flex size-5 shrink-0 items-center justify-center rounded-full text-[var(--faint)] hover:bg-[var(--hover)]"
        >
          <ChevronRight
            size={13}
            className={clsx('transition-transform duration-150', open && 'rotate-90')}
          />
        </button>
        <EntryIcon name={name} isDir size={16} active={selected || isAncestor} />
        <span className="truncate">{name}</span>
      </div>

      {open &&
        children?.map((child) => (
          <TreeNode
            key={child.path}
            path={child.path}
            depth={depth + 1}
            currentPath={currentPath}
            onNavigate={onNavigate}
          />
        ))}
    </div>
  )
}

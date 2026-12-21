import { useState } from 'react'
import { Blocks, Database, HardDrive, ShieldCheck, Users } from 'lucide-react'
import { can, type Perm } from '../../lib/api'
import { useApp } from '../../app/context'
import { GeneralPage } from './GeneralPage'
import { StorageAndTelegramPage } from './StorageAndTelegramPage'
import { UsersPage } from './UsersPage'
import { MaintenancePage } from './MaintenancePage'
import { PluginsPage } from './PluginsPage'

type Tab = 'general' | 'storage' | 'users' | 'plugins' | 'maintenance'

interface TabItem {
  id: Tab
  label: string
  icon: typeof ShieldCheck
  adminOnly?: boolean
  permission?: Perm
}

/**
 * Streamlined 5-tab Settings architecture (down from 8 fragmented tabs).
 * Non-administrators see only "常规与安全" (plus "插件管理" if granted).
 */
const TABS: TabItem[] = [
  { id: 'general', label: '常规与安全', icon: ShieldCheck },
  { id: 'storage', label: '存储与传输', icon: HardDrive, adminOnly: true },
  { id: 'users', label: '账号管理', icon: Users, adminOnly: true },
  { id: 'plugins', label: '插件管理', icon: Blocks, permission: 'plugins' },
  { id: 'maintenance', label: '维护与日志', icon: Database, adminOnly: true },
]

export function Settings({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { user, status, refreshStatus } = useApp()
  const [tab, setTab] = useState<Tab>('general')

  const isAdmin = user?.role === 'admin'
  const visibleTabs = TABS.filter(
    (t) => (!t.adminOnly || isAdmin) && (!t.permission || can(user, t.permission)),
  )

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--surface)] md:flex-row">
      {/* Left Google Account Style Settings Sub-Nav */}
      <aside className="shrink-0 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-3 md:w-[220px] md:border-b-0 md:border-r md:px-3 md:py-5">
        <div className="mb-3 px-1 md:px-3.5">
          <h1 className="text-[22px] font-normal tracking-tight text-[var(--ink)]">设置</h1>
          <p className="mt-0.5 truncate text-xs text-[var(--faint)]">
            {user?.username}
            {isAdmin ? ' · 管理员' : ''}
          </p>
        </div>

        {visibleTabs.length > 1 && (
          <nav className="flex gap-1 overflow-x-auto pb-0.5 md:flex-col md:overflow-visible md:pb-0">
            {visibleTabs.map((item) => {
              const Icon = item.icon
              const selected = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  data-active={selected ? 'true' : 'false'}
                  className="nav-pill shrink-0 !h-9.5 text-[13.5px] md:w-full"
                >
                  <Icon size={16} strokeWidth={selected ? 2.1 : 1.8} className="shrink-0" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
        )}
      </aside>

      {/* Main Content Scroll Area */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6">
        <div className="max-w-3xl space-y-4">
          {tab === 'general' && <GeneralPage webdavPath={status?.webdavPath} />}
          {tab === 'storage' && isAdmin && <StorageAndTelegramPage onChanged={refreshStatus} />}
          {tab === 'users' && isAdmin && <UsersPage currentUserId={user?.id ?? ''} />}
          {tab === 'plugins' && can(user, 'plugins') && <PluginsPage onNavigate={onNavigate} />}
          {tab === 'maintenance' && isAdmin && <MaintenancePage />}
        </div>
      </div>
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import {
  ChevronDown,
  Copy,
  KeyRound,
  Link2,
  LogOut,
  Monitor,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import clsx from 'clsx'
import { api, type Session, type ShareRecord } from '../../lib/api'
import { useApp } from '../../app/context'
import { COPY_FAILED, copyText } from '../../lib/clipboard'
import { formatBytes, formatDate } from '../../lib/format'
import {
  Button,
  Drawer,
  Field,
  IconButton,
  Input,
  Meter,
  Modal,
  Spinner,
  toast,
} from '../../components/primitives'
import { Section, Stat } from './shared'
import { SessionList } from './UsersPage'

const PERM_TEXT: Record<string, string> = {
  read: '浏览',
  download: '下载',
  upload: '上传',
  uploadLocal: 'VPS 本地上传',
  remoteFetch: '离线下载',
  mkdir: '新建目录',
  rename: '重命名',
  move: '移动',
  delete: '删除',
  webdav: 'WebDAV',
  stage: '服务器暂存',
  share: '生成直链',
  plugins: '插件',
}

/**
 * Streamlined "常规与安全" page: account usage, WebDAV address, and clean
 * Google Account style action rows for password, active sessions & share links
 * (opening focused modals/drawers on demand instead of cluttering the page).
 */
export function GeneralPage({ webdavPath }: { webdavPath?: string }) {
  const { user, status, signOut } = useApp()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [shares, setShares] = useState<ShareRecord[] | null>(null)
  const [showPerms, setShowPerms] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [sharesOpen, setSharesOpen] = useState(false)

  const loadSessions = useCallback(() => {
    void api.mySessions().then(setSessions).catch(() => setSessions([]))
  }, [])
  const loadShares = useCallback(() => {
    void api.shares().then(setShares).catch(() => setShares([]))
  }, [])

  useEffect(() => {
    loadSessions()
    loadShares()
  }, [loadSessions, loadShares])

  if (!user) return <Spinner />

  const perms = Array.isArray(user.perms) ? user.perms : []
  const usedBytes = user.usedBytes ?? 0
  const quotaBytes = user.quotaBytes ?? 0
  const fileCount = user.fileCount ?? 0
  const quotaSet = quotaBytes > 0
  const webdavUrl = webdavPath ? `${window.location.origin}${webdavPath}/` : ''

  return (
    <div className="space-y-4">
      <Section
        title="账号与用量"
        description={
          user.role === 'admin'
            ? `管理员账号 · TDrive ${status?.version ?? ''}`
            : user.permsInherited
              ? '普通用户（角色默认权限）'
              : '普通用户（自定义权限）'
        }
        actions={
          <Button variant="outline" size="sm" icon={<LogOut size={14} />} onClick={() => void signOut()}>
            退出登录
          </Button>
        }
      >
        <div className="space-y-3.5">
          {quotaSet ? (
            <Meter
              value={usedBytes}
              max={quotaBytes}
              label="存储配额"
              caption={`${formatBytes(usedBytes)} / ${formatBytes(quotaBytes)}`}
            />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="已上传容量" value={formatBytes(usedBytes)} accent />
              <Stat label="上传文件数" value={String(fileCount)} hint="配额不限" />
            </div>
          )}

          {user.scopePath && (
            <p className="rounded-xl bg-[var(--sunk)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
              当前账号根目录限定于{' '}
              <span className="font-[family-name:var(--font-mono)] text-[var(--ink)]">{user.scopePath}</span>
            </p>
          )}

          <div>
            <button
              type="button"
              onClick={() => setShowPerms((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
            >
              <span>{showPerms ? '收起权限明细' : `查看已授予的 ${perms.length} 项权限`}</span>
              <ChevronDown
                size={13}
                className={clsx('transition-transform', showPerms && 'rotate-180')}
              />
            </button>
            {showPerms && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {perms.map((perm) => (
                  <span key={perm} className="chip">
                    {PERM_TEXT[perm] ?? perm}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </Section>

      {webdavUrl && (
        <Section
          icon={<Link2 size={17} />}
          title="WebDAV 挂载"
          description="使用当前账号密码挂载至 rclone、Finder 或 Windows 资源管理器。"
        >
          <div className="flex items-center gap-2">
            <Input readOnly value={webdavUrl} className="font-[family-name:var(--font-mono)] text-xs" />
            <Button
              variant="tonal"
              size="sm"
              className="shrink-0"
              icon={<Copy size={14} />}
              onClick={() =>
                void copyText(webdavUrl).then((ok) =>
                  toast(ok ? 'WebDAV 地址已复制' : COPY_FAILED, ok ? 'success' : 'error'),
                )
              }
            >
              复制
            </Button>
          </div>
        </Section>
      )}

      <Section icon={<ShieldCheck size={17} />} title="安全与访问">
        <div className="-mx-2 divide-y divide-[var(--line)]">
          <ActionRow
            icon={<KeyRound size={16} />}
            title="登录密码"
            description="修改后所有已登录设备与 WebDAV 均需使用新密码"
            action={
              <Button variant="outline" size="sm" onClick={() => setPwOpen(true)}>
                修改密码
              </Button>
            }
          />
          <ActionRow
            icon={<Monitor size={16} />}
            title="登录会话"
            description={
              sessions === null ? '加载中…' : `当前共 ${sessions.length} 台活跃设备`
            }
            action={
              <Button variant="outline" size="sm" onClick={() => setSessionsOpen(true)}>
                管理会话
              </Button>
            }
          />
          <ActionRow
            icon={<Link2 size={16} />}
            title="公开直链"
            description={
              shares === null
                ? '加载中…'
                : shares.length > 0
                  ? `已生成 ${shares.length} 条有效直链`
                  : '尚未生成任何直链'
            }
            action={
              <Button variant="outline" size="sm" onClick={() => setSharesOpen(true)}>
                管理直链
              </Button>
            }
          />
        </div>
      </Section>

      <PasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />

      <Drawer
        open={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
        title="登录会话"
        description="注销后对应设备需重新登录。"
      >
        {sessions === null ? (
          <Spinner />
        ) : (
          <SessionList
            sessions={sessions}
            onRevoke={async (id) => {
              await api.revokeMySession(id)
              loadSessions()
              toast('会话已注销', 'success')
            }}
          />
        )}
      </Drawer>

      <Drawer
        open={sharesOpen}
        onClose={() => setSharesOpen(false)}
        title="公开直链"
        description="撤销后链接立即失效并中断正在进行的下载。"
      >
        {shares === null ? (
          <Spinner />
        ) : shares.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">尚未生成任何下载直链。</p>
        ) : (
          <div className="space-y-2">
            {shares.map((share) => (
              <div
                key={share.id}
                className="flex items-center gap-3 rounded-xl bg-[var(--sunk)] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-[var(--ink)]">
                    {share.kind === 'segment' ? `分卷 ${share.label}` : '完整文件'}
                    <span className="ml-2 font-[family-name:var(--font-mono)] font-normal text-[var(--faint)]">
                      {share.fileId.slice(0, 8)}…
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--faint)]">
                    创建于 {formatDate(Date.parse(share.createdAt))} · 已使用 {share.hits} 次
                  </p>
                </div>
                <IconButton
                  label="撤销直链"
                  onClick={async () => {
                    await api.revokeShare(share.id)
                    loadShares()
                    toast('直链已撤销', 'success')
                  }}
                >
                  <Trash2 size={15} className="text-[var(--color-danger)]" />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function ActionRow({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-2 py-3.5 first:pt-1 last:pb-1">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--sunk)] text-[var(--muted)]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[var(--ink)]">{title}</div>
        <div className="text-xs text-[var(--muted)]">{description}</div>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  )
}

function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setCurrent('')
      setNext('')
      setConfirm('')
      setError(null)
    }
  }, [open])

  const submit = async () => {
    if (next.length < 8) return setError('新密码至少 8 位字符')
    if (next !== confirm) return setError('两次输入的新密码不一致')
    setBusy(true)
    setError(null)
    try {
      await api.changeOwnPassword(current, next)
      toast('密码已修改，所有设备需重新登录', 'success')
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
      title="修改登录密码"
      description="修改密码将使当前所有设备会话失效，WebDAV 亦须同步更新。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            更新密码
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="当前密码">
          <Input
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </Field>
        <Field label="新密码" hint="至少 8 位字符">
          <Input
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
          />
        </Field>
        <Field label="确认新密码" error={error ?? undefined}>
          <Input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
            autoComplete="new-password"
          />
        </Field>
      </div>
    </Modal>
  )
}

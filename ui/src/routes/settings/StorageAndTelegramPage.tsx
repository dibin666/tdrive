import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import clsx from 'clsx'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Feather,
  Gauge,
  HardDrive,
  KeyRound,
  LogOut,
  Radio,
  RefreshCw,
  Rocket,
  RotateCcw,
  Scale,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  api,
  type CacheStatus,
  type RuntimeSettings,
  type Stats,
  type TelegramAccountExport,
} from '../../lib/api'
import { formatBytes } from '../../lib/format'
import { useApp } from '../../app/context'
import {
  Button,
  Field,
  Input,
  Meter,
  Modal,
  Select,
  Slider,
  Spinner,
  Switch,
  confirmDialog,
  toast,
} from '../../components/primitives'
import { ChannelStep, LoginStep } from '../Setup'
import { AccountsSection } from './AccountsSection'
import { Line, Section, Stat, StatusDot } from './shared'

const MAX_UPLOAD_PARTS = 4000
const KIB = 1024
const MIB = 1024 * 1024
const GIB = 1024 * 1024 * 1024
const PART_SIZES = [16, 32, 64, 128, 256, 512].map((kib) => kib * KIB)

interface Preset {
  id: string
  label: string
  icon: typeof Feather
  blurb: string
  values: Partial<RuntimeSettings>
}

const PRESETS: Preset[] = [
  {
    id: 'safe',
    label: '保守',
    icon: Feather,
    blurb: '家庭宽带或易限流网络，请求平缓稳定。',
    values: {
      uploadPartSize: 256 * KIB,
      segmentSize: 1024 * MIB,
      rateLimitMs: 300,
      poolSize: 4,
      uploadThreads: 4,
      streamConcurrency: 3,
      uploadConcurrency: 1,
      downloadConcurrency: 1,
      maxDownloadConns: 4,
    },
  },
  {
    id: 'balanced',
    label: '均衡',
    icon: Scale,
    blurb: '标准推荐配置，适合绝大多数 VPS 环境。',
    values: {
      uploadPartSize: 512 * KIB,
      segmentSize: 1900 * MIB,
      rateLimitMs: 100,
      poolSize: 8,
      uploadThreads: 8,
      streamConcurrency: 6,
      uploadConcurrency: 2,
      downloadConcurrency: 2,
      maxDownloadConns: 8,
    },
  },
  {
    id: 'fast',
    label: '极速',
    icon: Rocket,
    blurb: '高带宽服务器，最高吞吐但更易触发限流。',
    values: {
      uploadPartSize: 512 * KIB,
      segmentSize: 1900 * MIB,
      rateLimitMs: 30,
      poolSize: 16,
      uploadThreads: 16,
      streamConcurrency: 12,
      uploadConcurrency: 4,
      downloadConcurrency: 4,
      maxDownloadConns: 16,
    },
  },
]

function clampSegment(segment: number, partSize: number): number {
  const max = Math.min(2000 * MIB, partSize * MAX_UPLOAD_PARTS)
  const snapped = Math.round(segment / partSize) * partSize
  return Math.max(partSize, Math.min(max, snapped))
}

/**
 * Unified, streamlined "存储与传输" settings page combining Telegram connection,
 * multi-account failover, storage overview & services, and preset-first
 * performance tuning (with granular sliders neatly tucked behind an accordion).
 */
export function StorageAndTelegramPage({ onChanged }: { onChanged: () => Promise<void> }) {
  const { status } = useApp()
  const tg = status?.telegram

  const [settings, setSettings] = useState<RuntimeSettings | null>(null)
  const [draft, setDraft] = useState<RuntimeSettings | null>(null)
  const [cache, setCache] = useState<CacheStatus | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [reconnecting, setReconnecting] = useState(false)
  const [showChannelModal, setShowChannelModal] = useState(false)
  const [showCredsModal, setShowCredsModal] = useState(false)
  const [showMigrationModal, setShowMigrationModal] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const loadCache = useCallback(() => {
    void api.cache().then(setCache).catch(() => {})
  }, [])

  const reloadSettings = useCallback(() => {
    void api
      .settings()
      .then((value) => {
        setSettings(value)
        setDraft(value)
        setLoadError(null)
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)))
  }, [])

  useEffect(() => {
    reloadSettings()
    void api.stats().then(setStats).catch(() => {})
    loadCache()
  }, [reloadSettings, loadCache])

  const patchDraft = (next: Partial<RuntimeSettings>) => {
    setDraft((prev) => {
      if (!prev) return prev
      const merged = { ...prev, ...next }
      return { ...merged, segmentSize: clampSegment(merged.segmentSize, merged.uploadPartSize) }
    })
  }

  const activePreset = useMemo(() => {
    if (!draft) return null
    return (
      PRESETS.find((preset) =>
        Object.entries(preset.values).every(
          ([key, value]) => draft[key as keyof RuntimeSettings] === value,
        ),
      )?.id ?? null
    )
  }, [draft])

  const dirty = useMemo(() => {
    if (!settings || !draft) return false
    const keys: (keyof RuntimeSettings)[] = [
      'localRoot',
      'cacheDir',
      'cacheLimit',
      'cacheTtlHours',
      'shareTtlHours',
      'webdavEnabled',
      'segmentSize',
      'uploadPartSize',
      'rateLimitMs',
      'poolSize',
      'uploadThreads',
      'streamConcurrency',
      'uploadConcurrency',
      'downloadConcurrency',
      'maxDownloadConns',
      'downloadGraceMs',
    ]
    return keys.some((k) => settings[k] !== draft[k])
  }, [settings, draft])

  const saveAll = async () => {
    if (!draft) return
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await api.updateSettings({
        localRoot: draft.localRoot.trim(),
        cacheDir: draft.cacheDir.trim(),
        cacheLimit: draft.cacheLimit,
        cacheTtlHours: draft.cacheTtlHours,
        shareTtlHours: draft.shareTtlHours,
        webdavEnabled: draft.webdavEnabled,
        segmentSize: draft.segmentSize,
        uploadPartSize: draft.uploadPartSize,
        rateLimitMs: draft.rateLimitMs,
        poolSize: draft.poolSize,
        uploadThreads: draft.uploadThreads,
        streamConcurrency: draft.streamConcurrency,
        uploadConcurrency: draft.uploadConcurrency,
        downloadConcurrency: draft.downloadConcurrency,
        maxDownloadConns: draft.maxDownloadConns,
        downloadGraceMs: draft.downloadGraceMs,
      })
      setSettings(saved)
      setDraft(saved)
      await onChanged()
      loadCache()
      toast('存储与传输配置已保存并立即生效', 'success')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const purgeCache = async () => {
    const ok = await confirmDialog({
      title: '清空下载暂存？',
      description: '将删除所有已暂存的组装文件，正在进行的暂存任务会被中断。',
      confirmLabel: '立即清理',
      danger: true,
    })
    if (!ok) return
    try {
      const result = await api.purgeCache()
      toast(`已释放 ${formatBytes(result.freed)}`, 'success')
      loadCache()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  if (!tg || !draft) {
    return (
      <Section icon={<HardDrive size={17} />} title="存储与传输">
        {loadError ? (
          <p className="text-sm text-[var(--color-danger)]">{loadError}</p>
        ) : (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}
      </Section>
    )
  }

  const hasCredentials = Boolean(settings?.appId)
  const signedIn = tg.state === 'ready'
  const hasChannel = status?.hasChannel ?? false
  const fullyConfigured = hasCredentials && signedIn && hasChannel

  const accountName = tg.firstName || tg.username || (tg.userId ? String(tg.userId) : '')

  const stateMeta: Record<string, { tone: 'ok' | 'warn' | 'error' | 'idle' | 'busy'; label: string; hint: string }> = {
    ready: {
      tone: hasChannel ? 'ok' : 'warn',
      label: hasChannel ? '已连接' : '待选择存储频道',
      hint: hasChannel ? '存储后端正常，支持文件读写与流式读取' : '账号已登录，请选择或创建专属存储频道',
    },
    connecting: { tone: 'busy', label: '连接中', hint: '正在建立 Telegram MTProto 会话' },
    unauthorized: { tone: 'warn', label: '未登录', hint: 'API 凭据已就绪，请登录 Telegram 账号' },
    unconfigured: { tone: 'idle', label: '未配置', hint: '请先填写 Telegram api_id 与 api_hash' },
    error: { tone: 'error', label: '连接失败', hint: tg.error || '请检查网络、代理或 API 凭据' },
  }
  const conn = stateMeta[tg.state] ?? stateMeta.error

  const cacheLimitGiB = Math.round(draft.cacheLimit / GIB)
  const maxSegmentMiB = (draft.uploadPartSize * MAX_UPLOAD_PARTS) / MIB
  const segmentMiB = draft.segmentSize / MIB
  const stepMiB = draft.uploadPartSize / MIB
  const partsPerSegment = Math.round(draft.segmentSize / draft.uploadPartSize)
  const peakConnections = Number(draft.poolSize) * draft.uploadThreads

  const activeStep = !hasCredentials ? 1 : !signedIn ? 2 : 3

  return (
    <div className="space-y-7">
      {/* 1. Telegram Connection & Onboarding */}
      <Section
        icon={<Send size={17} />}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap">Telegram 存储连接</span>
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--sunk)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)]">
              <StatusDot tone={conn.tone} />
              <span>{conn.label}</span>
            </span>
          </span>
        }
        description={conn.hint}
      >
        {signedIn && (
          <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-[var(--sunk)] px-4 py-3 text-xs">
            <span className="text-[var(--muted)]">
              账号 <strong className="ml-1 font-medium text-[var(--ink)]">{accountName || '—'}</strong>
            </span>
            {tg.phone && (
              <span className="text-[var(--muted)]">
                手机 <strong className="ml-1 font-medium text-[var(--ink)]">{tg.phone}</strong>
              </span>
            )}
            <span className="text-[var(--muted)]">
              节点 <strong className="ml-1 font-medium text-[var(--ink)]">{tg.dc ? `DC${tg.dc}` : '—'}</strong>
            </span>
            <span className="text-[var(--muted)]">
              频道{' '}
              <strong className="ml-1 font-medium text-[var(--ink)]">
                {status?.channelTitle || (hasChannel ? '已配置' : '未指定')}
              </strong>
            </span>
            <span className="text-[var(--muted)]">
              Premium <strong className="ml-1 font-medium text-[var(--ink)]">{tg.premium ? '是' : '否'}</strong>
            </span>
          </div>
        )}

        {(hasChannel || hasCredentials || signedIn) && (
          <div className={clsx('flex flex-wrap items-center gap-1.5', signedIn && 'mt-3')}>
            {hasChannel && signedIn && (
              <Button size="sm" variant="tonal" icon={<Radio size={14} />} onClick={() => setShowChannelModal(true)}>
                更换频道
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<ArrowLeftRight size={14} />} onClick={() => setShowMigrationModal(true)}>
              迁移
            </Button>
            {hasCredentials && (
              <Button size="sm" variant="ghost" icon={<KeyRound size={14} />} onClick={() => setShowCredsModal(true)}>
                凭据
              </Button>
            )}
            {hasCredentials && (
              <Button
                size="sm"
                variant="ghost"
                icon={<RefreshCw size={14} />}
                loading={reconnecting}
                onClick={async () => {
                  setReconnecting(true)
                  try {
                    if (settings?.appId && settings.appHash) {
                      await api.configureTelegram(settings.appId, settings.appHash)
                    }
                    await onChanged()
                    toast('已重新建立 Telegram 连接', 'success')
                  } catch (err) {
                    toast(err instanceof Error ? err.message : String(err), 'error')
                  } finally {
                    setReconnecting(false)
                  }
                }}
              >
                重连
              </Button>
            )}
            {signedIn && (
              <Button
                size="sm"
                variant="danger"
                icon={<LogOut size={14} />}
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: '退出 Telegram 账号？',
                    description: '已存储的文件会安全保留在频道中，但重新登录前无法读写网盘文件。',
                    confirmLabel: '退出登录',
                    danger: true,
                  })
                  if (!ok) return
                  try {
                    await api.telegramLogout()
                    await onChanged()
                    toast('已退出 Telegram 账号', 'success')
                  } catch (err) {
                    toast(err instanceof Error ? err.message : String(err), 'error')
                  }
                }}
              >
                退出
              </Button>
            )}
          </div>
        )}

        {/* Inline Guided Setup only shown when setup is incomplete */}
        {!fullyConfigured && (
          <div className={clsx('space-y-4', signedIn && 'mt-4')}>
            <ol className="flex items-center gap-2" aria-label="Telegram 配置步骤">
              {[
                { idx: 1, label: 'API 凭据', done: hasCredentials },
                { idx: 2, label: '账号登录', done: signedIn },
                { idx: 3, label: '存储频道', done: hasChannel },
              ].map((step, i) => {
                const current = activeStep === step.idx
                return (
                  <li key={step.idx} className="flex flex-1 items-center gap-2">
                    <span
                      className={clsx(
                        'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium',
                        step.done
                          ? 'bg-[var(--success-soft)] text-[var(--color-success)]'
                          : current
                            ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                            : 'bg-[var(--sunk)] text-[var(--faint)]',
                      )}
                    >
                      {step.done ? <Check size={13} /> : step.idx}
                    </span>
                    <span
                      className={clsx(
                        'truncate text-xs font-medium',
                        current ? 'text-[var(--ink)]' : 'text-[var(--muted)]',
                      )}
                    >
                      {step.label}
                    </span>
                    {i < 2 && <span className="h-px flex-1 bg-[var(--line)]" />}
                  </li>
                )
              })}
            </ol>

            <div className="pt-1">
              {activeStep === 1 && (
                <CredentialsForm
                  settings={settings}
                  onSaved={async () => {
                    reloadSettings()
                    await onChanged()
                  }}
                />
              )}
              {activeStep === 2 && <LoginStep onDone={onChanged} />}
              {activeStep === 3 && <ChannelStep onDone={onChanged} />}
            </div>
          </div>
        )}
      </Section>

      {/* 2. Multi-account failover pool */}
      {(hasCredentials || signedIn) && (
        <AccountsSection
          hasChannel={hasChannel}
          onChanged={onChanged}
        />
      )}

      {/* 3. Storage Overview, Paths & WebDAV */}
      <Section
        icon={<HardDrive size={17} />}
        title="存储空间与服务"
        description="网盘索引统计、VPS 挂载路径、下载暂存及 WebDAV 开关。"
      >
        <div className="space-y-5">
          {stats && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <Stat label="文件总数" value={stats.files.toLocaleString()} />
                <Stat label="目录数" value={stats.dirs.toLocaleString()} />
                <Stat label="存储分卷" value={stats.segments.toLocaleString()} />
                <Stat label="总存储容量" value={formatBytes(stats.totalBytes)} accent />
              </div>
              {stats.brokenFiles > 0 && (
                <p className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--color-danger)]">
                  检测到 {stats.brokenFiles} 个文件存在缺卷，无法完整下载。可在「维护与日志」中重建索引。
                </p>
              )}
            </div>
          )}

          {cache && (
            <div className="rounded-xl bg-[var(--sunk)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <Meter
                    value={cache.used}
                    max={cache.limit || 1}
                    label={`下载暂存占用（${cache.files} 个文件）`}
                    caption={
                      cache.limit > 0
                        ? `${formatBytes(cache.used)} / ${formatBytes(cache.limit)}`
                        : '已停用'
                    }
                  />
                </div>
                {cache.used > 0 && (
                  <Button
                    size="sm"
                    icon={<Trash2 size={13} />}
                    onClick={() => void purgeCache()}
                    className="shrink-0"
                  >
                    立即清理
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="VPS 本地上传目录" hint="留空停用；容器默认挂载 /vps">
              <Input
                value={draft.localRoot}
                placeholder="/vps"
                onChange={(e) => patchDraft({ localRoot: e.target.value })}
                className="font-[family-name:var(--font-mono)] text-xs"
              />
            </Field>
            <Field label="下载暂存目录" hint="留空使用数据目录下的 cache 子目录">
              <Input
                value={draft.cacheDir}
                placeholder={cache?.dir ?? '/data/cache'}
                onChange={(e) => patchDraft({ cacheDir: e.target.value })}
                className="font-[family-name:var(--font-mono)] text-xs"
              />
            </Field>
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            <Switch
              align="between"
              checked={draft.webdavEnabled}
              onChange={(webdavEnabled) => patchDraft({ webdavEnabled })}
              label="开启 WebDAV 服务"
              hint="关闭后 /dav 端点将拒绝挂载连接，已连接客户端会立即断开"
            />
          </div>
        </div>
      </Section>

      {/* 4. Performance Presets + Collapsible Advanced Tuning */}
      <Section
        icon={<Gauge size={17} />}
        title="传输性能与策略"
        description="选择符合服务器网络环境的预设即可，无需手动调整底层参数。"
      >
        <div className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {PRESETS.map((preset) => {
              const Icon = preset.icon
              const active = activePreset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patchDraft(preset.values)}
                  className={clsx(
                    'rounded-xl p-3.5 text-left transition-colors',
                    active
                      ? 'bg-[var(--selected-soft)] ring-1 ring-inset ring-[var(--primary)]'
                      : 'bg-[var(--sunk)] hover:bg-[var(--hover)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2">
                      <Icon
                        size={16}
                        className={active ? 'text-[var(--primary)]' : 'text-[var(--muted)]'}
                      />
                      <span
                        className={clsx(
                          'text-sm font-medium',
                          active ? 'text-[var(--primary)]' : 'text-[var(--ink)]',
                        )}
                      >
                        {preset.label}
                      </span>
                    </span>
                    {active && <Check size={15} className="text-[var(--primary)]" />}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{preset.blurb}</p>
                </button>
              )
            })}
          </div>

          {activePreset === null && (
            <p className="text-xs text-[var(--muted)]">当前正在使用自定义底层参数。</p>
          )}

          {/* Collapsible Advanced Tuning */}
          <div className="border-t border-[var(--line)] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal size={14} />
                高级参数微调（分片、并发、暂存上限与直链有效期）
              </span>
              <ChevronDown
                size={15}
                className={clsx('transition-transform', showAdvanced && 'rotate-180')}
              />
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-6 rounded-2xl bg-[var(--sunk)] p-4 sm:p-5">
                {/* Group A: Segmentation & Throughput */}
                <div className="space-y-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--faint)]">
                    分片与连接吞吐
                  </h3>
                  <Field label="Telegram 上传分片" hint="Telegram 要求分片大小可被 512 KiB 整除">
                    <Select
                      value={draft.uploadPartSize}
                      onChange={(e) => patchDraft({ uploadPartSize: Number(e.target.value) })}
                    >
                      {PART_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {size / KIB} KiB{size === 512 * KIB ? '（默认，最快）' : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field label="存储分片大小">
                    <Slider
                      value={Number(segmentMiB.toFixed(2))}
                      min={stepMiB}
                      max={Math.min(2000, maxSegmentMiB)}
                      step={stepMiB}
                      suffix="MiB"
                      onChange={(value) => patchDraft({ segmentSize: Math.round(value * MIB) })}
                      format={() => (
                        <>
                          {formatBytes(draft.segmentSize)} ＝ {partsPerSegment.toLocaleString()} ×{' '}
                          {draft.uploadPartSize / KIB} KiB；40 GB 文件约拆成{' '}
                          {Math.ceil((40 * 1024) / segmentMiB)} 卷。
                        </>
                      )}
                    />
                  </Field>

                  <Field label="请求间隔">
                    <Slider
                      value={draft.rateLimitMs}
                      min={10}
                      max={1000}
                      step={10}
                      suffix="ms"
                      onChange={(value) => patchDraft({ rateLimitMs: value })}
                      format={(value) => (
                        <span
                          className={clsx(
                            value < 50
                              ? 'text-[var(--color-danger)]'
                              : value < 100
                                ? 'text-[var(--color-warn)]'
                                : undefined,
                          )}
                        >
                          约 {Math.round(1000 / value)} 请求/秒。
                          {value < 50
                            ? ' 极易触发 FLOOD_WAIT 限流。'
                            : value < 100
                              ? ' 偏激进，网络不稳时可能限流。'
                              : ' 安全区间。'}
                        </span>
                      )}
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="MTProto 连接池">
                      <Slider
                        value={Number(draft.poolSize)}
                        min={1}
                        max={32}
                        onChange={(value) => patchDraft({ poolSize: value })}
                        format={() => `活跃账号建立 ${draft.poolSize} 条连接`}
                      />
                    </Field>
                    <Field label="单文件上传线程数">
                      <Slider
                        value={draft.uploadThreads}
                        min={1}
                        max={32}
                        onChange={(value) => patchDraft({ uploadThreads: value })}
                        format={() => `预估峰值约 ${peakConnections} 并发请求`}
                      />
                    </Field>
                  </div>

                  <Field label="单下载并发预取块数">
                    <Slider
                      value={draft.streamConcurrency}
                      min={1}
                      max={32}
                      onChange={(value) => patchDraft({ streamConcurrency: value })}
                      format={() => `读取时并行预取 ${draft.streamConcurrency} 个 1 MiB 分块`}
                    />
                  </Field>
                </div>

                {/* Group B: Concurrency Queue */}
                <div className="space-y-4 border-t border-[var(--line)] pt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--faint)]">
                    全局并发队列
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="同时上传任务上限">
                      <Slider
                        value={draft.uploadConcurrency}
                        min={1}
                        max={16}
                        suffix="个"
                        onChange={(value) => patchDraft({ uploadConcurrency: value })}
                        format={() => `最多 ${draft.uploadConcurrency} 个文件并行上传`}
                      />
                    </Field>
                    <Field label="同时下载任务上限">
                      <Slider
                        value={draft.downloadConcurrency}
                        min={1}
                        max={16}
                        suffix="个"
                        onChange={(value) => patchDraft({ downloadConcurrency: value })}
                        format={() => `最多 ${draft.downloadConcurrency} 个文件并行下载`}
                      />
                    </Field>
                  </div>

                  <Field label="单任务最大下载连接数">
                    <Slider
                      value={draft.maxDownloadConns}
                      min={1}
                      max={32}
                      suffix="条"
                      onChange={(value) => patchDraft({ maxDownloadConns: value })}
                      format={() => `多线程下载最多分配 ${draft.maxDownloadConns} 条连接`}
                    />
                  </Field>
                </div>

                {/* Group C: Cache & Share Lifecycle */}
                <div className="space-y-4 border-t border-[var(--line)] pt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--faint)]">
                    暂存与公开直链策略
                  </h3>
                  <Field label="暂存容量上限">
                    <Slider
                      value={cacheLimitGiB}
                      min={0}
                      max={500}
                      step={1}
                      suffix="GiB"
                      onChange={(value) => patchDraft({ cacheLimit: Math.round(value * GIB) })}
                      format={(value) =>
                        value === 0
                          ? '设为 0 将关闭暂存功能，分卷文件仅支持直连或逐卷下载。'
                          : `超出 ${value} GiB 后按 LRU 自动清理旧暂存。`
                      }
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="暂存保留时长">
                      <Slider
                        value={draft.cacheTtlHours || 24}
                        min={1}
                        max={720}
                        step={1}
                        suffix="小时"
                        onChange={(value) => patchDraft({ cacheTtlHours: value })}
                        format={(value) => `完成后保留 ${value} 小时自动清理`}
                      />
                    </Field>
                    <Field label="直链默认有效期">
                      <Slider
                        value={draft.shareTtlHours}
                        min={0}
                        max={8760}
                        step={1}
                        suffix="小时"
                        onChange={(value) => patchDraft({ shareTtlHours: value })}
                        format={(value) =>
                          value === 0
                            ? '默认永久有效，需手动撤销'
                            : `约 ${(value / 24).toFixed(1)} 天后自动失效`
                        }
                      />
                    </Field>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Section>

      {/* Unified Save Bar */}
      {saveError && <p className="text-xs text-[var(--color-danger)]">{saveError}</p>}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => void saveAll()}>
          {dirty ? '保存更改并生效' : '配置已是最新'}
        </Button>
        {dirty && (
          <Button icon={<RotateCcw size={14} />} onClick={() => setDraft(settings)}>
            撤销修改
          </Button>
        )}
      </div>

      {/* Modals */}
      <Modal
        open={showChannelModal}
        onClose={() => setShowChannelModal(false)}
        title="更换存储频道"
        description="已有文件保留在原频道且可正常读取；后续新上传的文件将写入新频道。"
        width="max-w-lg"
      >
        <ChannelStep
          onDone={async () => {
            await onChanged()
            setShowChannelModal(false)
          }}
        />
      </Modal>

      <Modal
        open={showCredsModal}
        onClose={() => setShowCredsModal(false)}
        title="修改 Telegram API 凭据"
        description="更新 api_id 与 api_hash 后将自动重新建立连接。"
        width="max-w-lg"
      >
        <CredentialsForm
          settings={settings}
          onSaved={async () => {
            reloadSettings()
            await onChanged()
            setShowCredsModal(false)
          }}
        />
      </Modal>

      <MigrationModal
        open={showMigrationModal}
        onClose={() => setShowMigrationModal(false)}
        ready={signedIn}
        onChanged={onChanged}
      />
    </div>
  )
}

function CredentialsForm({
  settings,
  onSaved,
}: {
  settings: RuntimeSettings | null
  onSaved: () => Promise<void>
}) {
  const [appId, setAppId] = useState('')
  const [appHash, setAppHash] = useState('')
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!settings) return
    setAppId(settings.appId ? String(settings.appId) : '')
    setAppHash(settings.appHash)
  }, [settings])

  const absorbPaste = (text: string) => {
    const id = text.match(/\b(\d{5,10})\b/)
    const hash = text.match(/\b([a-f0-9]{32})\b/i)
    if (id && hash) {
      setAppId(id[1])
      setAppHash(hash[1])
      toast('已自动解析剪贴板中的 api_id 与 api_hash', 'success')
      return true
    }
    return false
  }

  const save = async () => {
    const id = Number(appId.trim())
    if (!Number.isInteger(id) || id <= 0) {
      setError('api_id 必须为正整数')
      return
    }
    if (!/^[a-f0-9]{32}$/i.test(appHash.trim())) {
      setError('api_hash 必须为 32 位十六进制字符')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await api.updateSettings({ appId: id, appHash: appHash.trim() })
      await onSaved()
      toast('凭据已保存，正在建立连接', 'success')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return <Spinner />

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[var(--sunk)] p-3.5 text-xs leading-relaxed text-[var(--muted)]">
        <p className="mb-1.5 font-medium text-[var(--ink)]">如何获取 API 凭据</p>
        <ol className="list-decimal space-y-0.5 pl-4">
          <li>
            前往{' '}
            <a
              href="https://my.telegram.org/apps"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-[var(--primary)] hover:underline"
            >
              my.telegram.org/apps
              <ExternalLink size={10} />
            </a>{' '}
            登录 Telegram 开发者后台
          </li>
          <li>创建应用（平台选 Desktop），复制生成的 api_id 与 api_hash</li>
        </ol>
        <p className="mt-1.5 text-[var(--faint)]">凭据仅保存在本地服务器，不向任何外部传输。</p>
      </div>

      <Field label="api_id" hint="支持直接粘贴整段网页内容自动识别">
        <Input
          value={appId}
          inputMode="numeric"
          onChange={(e) => setAppId(e.target.value)}
          onPaste={(e) => {
            if (absorbPaste(e.clipboardData.getData('text'))) e.preventDefault()
          }}
          placeholder="1234567"
        />
      </Field>

      <Field label="api_hash" error={error ?? undefined}>
        <div className="relative">
          <Input
            value={appHash}
            type={reveal ? 'text' : 'password'}
            onChange={(e) => setAppHash(e.target.value)}
            onPaste={(e) => {
              if (absorbPaste(e.clipboardData.getData('text'))) e.preventDefault()
            }}
            className="pr-10 font-[family-name:var(--font-mono)] text-xs"
            placeholder="0123456789abcdef0123456789abcdef"
          />
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            aria-label={reveal ? '隐藏' : '显示'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--faint)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      </Field>

      <Button variant="primary" icon={<Send size={14} />} loading={busy} onClick={() => void save()}>
        保存并建立连接
      </Button>
    </div>
  )
}

function MigrationModal({
  open,
  onClose,
  ready,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  ready: boolean
  onChanged: () => Promise<void>
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const exportAccount = async () => {
    setBusy(true)
    try {
      const account = await api.exportTelegramAccount()
      const blob = new Blob([JSON.stringify(account, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'tdrive-telegram-account.json'
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      toast('Telegram 凭据已导出，请妥善保管', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const importAccount = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return

    const ok = await confirmDialog({
      title: '导入账号配置？',
      description: '导入新配置将覆盖当前 Telegram 登录会话与 API 凭据。',
      confirmLabel: '确认导入',
      danger: true,
    })
    if (!ok) return

    setBusy(true)
    try {
      const account = JSON.parse(await file.text()) as TelegramAccountExport
      await api.importTelegramAccount(account)
      await onChanged()
      toast('Telegram 账号配置已导入', 'success')
      onClose()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="账号会话迁移"
      description="导出登录会话与 API 凭据，更换服务器时直接导入即可免验证码登录。"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-3.5 py-3 text-xs leading-relaxed text-[var(--color-danger)]">
          <Database size={15} className="mt-0.5 shrink-0" />
          <span>导出文件包含完整的 Telegram 会话凭据，持有者可访问你的存储频道，请务必妥善保管。</span>
        </div>

        <Line label="当前状态" value={ready ? '已连接，支持导出或导入' : '未登录，仅支持导入'} />

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="tonal"
            icon={<Download size={14} />}
            loading={busy}
            disabled={!ready}
            onClick={() => void exportAccount()}
          >
            导出配置文件
          </Button>
          <Button icon={<Upload size={14} />} loading={busy} onClick={() => fileInput.current?.click()}>
            导入配置文件
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void importAccount(event)}
          />
        </div>
      </div>
    </Modal>
  )
}

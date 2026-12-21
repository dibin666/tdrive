// The API client. Access tokens are short-lived and kept in memory only; the
// refresh token lives in an HttpOnly cookie the script cannot read, so a
// successful XSS cannot walk away with a durable session.

export type Role = 'admin' | 'user'

/** Every permission the server knows. The catalogue endpoint returns the
 *  authoritative list; this type exists so the UI cannot typo one. */
export type Perm =
  | 'read'
  | 'download'
  | 'upload'
  | 'uploadLocal'
  | 'remoteFetch'
  | 'mkdir'
  | 'rename'
  | 'move'
  | 'delete'
  | 'webdav'
  | 'stage'
  | 'share'
  | 'plugins'

export interface User {
  id: string
  username: string
  role: Role
  createdAt: string
  updatedAt: string
  enabled: boolean
  scopePath: string
  quotaBytes: number
  note: string
  lastLoginIp?: string
  lastLoginAt?: number
  perms: Perm[]
  /** True when the permissions come from the role rather than a stored mask. */
  permsInherited: boolean
  usedBytes: number
  fileCount: number
  sessions: number
}

export interface Session {
  id: string
  userAgent: string
  ip: string
  createdAt: string
  lastUsedAt: string
  expiresAt: string
  current: boolean
}

export interface AuditEntry {
  id: string
  at: string
  actorId?: string
  actorName: string
  action: string
  target?: string
  detail?: string
  ip?: string
}

export interface Entry {
  name: string
  path: string
  isDir: boolean
  size: number
  mime?: string
  id: string
  segmentCount?: number
  status?: string
  thumbUrl?: string
  modifiedAt: number
  createdAt: number
}

export interface Crumb {
  name: string
  path: string
}

export interface Listing {
  path: string
  entries: Entry[]
  breadcrumbs: Crumb[]
}

export interface TelegramStatus {
  state: 'unconfigured' | 'connecting' | 'unauthorized' | 'ready' | 'error'
  error?: string
  userId?: number
  username?: string
  firstName?: string
  phone?: string
  premium: boolean
  dc?: number
  awaitingCode: boolean
  awaitingPassword: boolean
  /** How long Telegram has told this account to wait. Non-zero means new
   *  transfers can fail over to another account. */
  cooldownMs?: number
  channelReady: boolean
  channelChecked: boolean
}

/**
 * One Telegram login. A drive may hold several as primary and fallback logins:
 * Telegram meters rate limits and transfer quota per account, while the drive's
 * task queue remains global. Several api_id values on one phone number share one
 * Telegram budget.
 */
export interface TelegramAccount {
  id: string
  label: string
  appId: number
  /** A server-side masked proxy URL, never the proxy password itself. */
  proxyUrl?: string
  /** The current storage channel; canPost says whether this account can use it. */
  channelTitle?: string
  enabled: boolean
  isPrimary: boolean
  status: TelegramStatus
  /** Admitted to the storage channel with posting rights. Without this the
   *  account is configured but carries no transfers. */
  canPost: boolean
  inChannel: boolean
  activeUploads: number
  activeDownloads: number
  uploadDailyQuota: number
  downloadDailyQuota: number
  uploadUsedToday: number
  downloadUsedToday: number
  uploadReservedToday: number
  downloadReservedToday: number
  uploadRemainingToday: number
  downloadRemainingToday: number
  quotaDate: string
  quotaResetAt: number
}

export interface TelegramAccountExport {
  format: 'tdrive-telegram-account'
  version: number
  appId: number
  appHash: string
  session: string
}

export interface Status {
  needsSetup: boolean
  telegram: TelegramStatus
  hasChannel: boolean
  channelTitle?: string
  version: string
  segmentSize: number
  localEnabled: boolean
  webdavPath?: string
}

export interface PluginRoute {
  path: string
  methods?: string[]
  ui?: boolean
}

/** PluginArtifact is one prebuilt executable, keyed in the manifest by
 *  "goos/goarch". tdrive installs the entry matching the server it runs on. */
export interface PluginArtifact {
  url: string
  sha256: string
}

export interface PluginManifest {
  id: string
  name: string
  description?: string
  version: string
  sdkVersion: string
  apiVersion: number
  minTdriveVersion?: string
  author: string
  license: string
  repositoryUrl: string
  documentationUrl?: string
  artifacts: Record<string, PluginArtifact>
  entrypoint?: string
  capabilities?: string[]
  events?: string[]
  routes?: PluginRoute[]
}

export type PluginLifecycle = 'active' | 'disabled' | 'error' | 'stopped'

export interface PluginStatus {
  id: string
  manifest: PluginManifest
  enabled: boolean
  status: PluginLifecycle | string
  source: string
  manifestUrl?: string
  manifestDigest: string
  binaryDigest: string
  error?: string
  installedAt: string
  updatedAt: string
}

/** uiRoute returns the path a plugin declared as its user interface, with the
 *  wildcard suffix stripped so it can be used as a URL. Both the sidebar and
 *  the settings page ask this question, and two copies of a manifest-parsing
 *  rule is one copy too many. */
export function uiRoute(plugin: PluginStatus): string | null {
  const route = plugin.manifest.routes?.find((item) => item.ui)
  return route ? route.path.replace(/\/\*$/, '') : null
}

/** pluginFrameSrc builds the same-origin URL a plugin's own page is served
 *  from. The page is a browser navigation rather than an XHR, so it carries the
 *  session cookie instead of the in-memory access token — which is why this
 *  sits beside rawUrl rather than going through the fetch wrapper. */
export function pluginFrameSrc(plugin: PluginStatus) {
  return `/plugins/${encodeURIComponent(plugin.id)}${uiRoute(plugin) ?? '/'}`
}

export interface PluginInspection {
  inspectionId: string
  manifest: PluginManifest
  manifestUrl: string
  manifestDigest: string
  platform: string
  binaryUrl: string
  binaryDigest: string
  compatible: boolean
  isUpdate: boolean
  currentVersion?: string
  warning?: string
  expiresAt: string
}

export interface PluginStoreItem {
  id: string
  name: string
  description?: string
  version: string
  author: string
  repositoryUrl: string
  manifestUrl: string
  manifestDigest: string
  documentationUrl?: string
  license: string
  tags?: string[]
  /** Whether the calling account already has this one. The index itself is a
   *  public document and identical for everybody; only this marker is
   *  personal, because somebody else's installation says nothing about mine. */
  installed?: boolean
  installedVersion?: string
}

export interface PluginStoreIndex {
  updatedAt?: string
  plugins: PluginStoreItem[]
}

/** One installed plugin's update state. manifestUrl and manifestDigest go back
 *  into inspectPlugin, so installing an update takes the same review-and-confirm
 *  path as a first installation. */
export interface PluginUpdate {
  id: string
  name: string
  currentVersion: string
  latestVersion?: string
  manifestUrl?: string
  manifestDigest?: string
  available: boolean
  origin?: 'store' | 'manifest'
  error?: string
}

export interface PluginUpdateReport {
  plugins: PluginUpdate[]
  checkedAt: string
  available: number
  storeError?: string
}

export interface LocalEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  modifiedAt: number
}

export interface LocalListing {
  path: string
  entries: LocalEntry[]
  breadcrumbs: Crumb[]
}

export interface RuntimeSettings {
  appId: number
  appHash: string
  localRoot: string
  segmentSize: number
  poolSize: number
  uploadThreads: number
  uploadPartSize: number
  rateLimitMs: number
  streamConcurrency: number
  uploadConcurrency: number
  downloadConcurrency: number
  webdavEnabled: boolean
  logLevel: string
  cacheDir: string
  cacheLimit: number
  cacheTtlHours: number
  maxDownloadConns: number
  downloadGraceMs: number
  shareTtlHours: number

}

export type JobStatus = 'pending' | 'running' | 'complete' | 'failed' | 'cancelled'

export interface UploadJob {
  id: string
  kind?: 'upload'
  fileId?: string
  dirId?: string
  name: string
  totalSize: number
  segmentSize: number
  segmentCount: number
  uploadedBytes: number
  status: JobStatus
  error?: string
  source?: string
  sourceUrl?: string
  createdAt: number | string
  updatedAt: number | string
  startedAt?: number
  finishedAt?: number
  /** Bytes per second across the window the transfer was actually moving. */
  avgSpeed?: number
  /** Current bytes per second, set only for transfers the server drives
   *  itself — WebDAV writes, VPS-local uploads and remote fetches. A browser
   *  upload reports its own rate and leaves this absent. */
  speed?: number
}

/** The modes a client can ask the server for. */
export type DownloadMode = 'direct' | 'staged' | 'segments'

/** The modes a recorded download can have. A WebDAV read is recorded but never
 *  requested — the mount is what starts it — so it exists here and not above. */
export type DownloadKind = DownloadMode | 'webdav'
export type DownloadStatus =
  | 'pending'
  | 'running'
  | 'ready'
  | 'complete'
  | 'failed'
  | 'cancelled'
  | 'expired'

export interface DownloadJob {
  id: string
  kind?: 'download'
  fileId?: string
  name: string
  totalSize: number
  downloadedBytes: number
  segmentCount?: number
  mode: DownloadKind
  status: DownloadStatus
  error?: string
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
  expiresAt?: number
  avgSpeed?: number
  /** Current bytes per second of a staged download, which the server copies. */
  speed?: number
  url?: string
}

/** Server-authoritative aggregate transfer metrics computed over the caller's
 *  unfiltered transfer scope. */
export interface TransferSummary {
  activeCount: number
  activeUploads: number
  activeDownloads: number
  uploadSpeed: number
  downloadSpeed: number
  completedToday: number
  bytesToday: number
  totalFinished: number
  sources: string[]
}

/** One row of the merged transfer list with normalized flat fields plus
 *  optional upload/download details. */
export interface TransferRow {
  id: string
  kind: 'upload' | 'download'
  name: string
  status: string
  active?: boolean
  totalSize?: number
  doneBytes?: number
  speed?: number
  avgSpeed?: number
  source?: string
  mode?: string
  segmentCount?: number
  fileId?: string
  error?: string
  url?: string
  sourceUrl?: string
  createdAt: number
  startedAt?: number
  finishedAt?: number
  upload?: UploadJob
  download?: DownloadJob
}

export interface TransferListResponse {
  transfers: TransferRow[]
  total: number
  summary?: TransferSummary
  sources?: string[]
}

export interface TransferFilter {
  kind?: 'upload' | 'download'
  status?: string[]
  source?: string[]
  from?: number
  to?: number
  q?: string
  limit?: number
  all?: boolean
}

export interface SegmentBound {
  index: number
  start: number
  size: number
}

export interface UploadPlan {
  job: UploadJob
  segmentSize: number
  segmentBounds: SegmentBound[]
  pending: number[]
}

export interface DownloadModeInfo {
  mode: DownloadMode
  available: boolean
  recommended: boolean
  reason?: string
}

export interface CacheStatus {
  dir: string
  used: number
  limit: number
  files: number
}

export interface DownloadOptions {
  fileId: string
  name: string
  size: number
  mime?: string
  segmentCount: number
  segmentBounds?: SegmentBound[]
  modes: DownloadModeInfo[]
  maxConnections: number
  staged?: DownloadJob
  cache: CacheStatus
}

export interface MediaLink {
  url: string
  download: string
}

export interface ShareLinkBody {
  id: string
  url: string
  kind: 'file' | 'segment'
  index?: number
  name: string
  size: number
  expiresAt?: number
}

export interface ShareResponse {
  file: ShareLinkBody
  segments?: ShareLinkBody[]
}

export interface ShareRecord {
  id: string
  fileId: string
  kind: 'file' | 'segment'
  label?: string
  revoked: boolean
  hits: number
  createdAt: string
}

export interface Channel {
  id: string
  tgId: number
  title: string
  isDefault: boolean
  createdAt: string
}

/** Choosing a storage channel also admits the other accounts to it. joinedBy
 *  lists, by account id, the ones that could not be admitted. */
export interface ChannelResult {
  channel: Channel
  joinedBy?: Record<string, string>
}

export interface ChannelOption {
  tgId: number
  accessHash?: number
  title: string
  username?: string
  canPost: boolean
  participants?: number
}

/** What one Telegram account can see, next to the channel this drive actually
 *  stores into — enough for the picker to point at the right row instead of
 *  asking someone to recognise a channel by name. */
export interface AccountChannels {
  channels: ChannelOption[]
  storage: { tgId: number; title: string }
}

export interface Stats {
  dirs: number
  files: number
  segments: number
  totalBytes: number
  brokenFiles: number
  pendingFiles: number
}

export interface IndexStatus {
  scanned: number
  dirs: number
  files: number
  segments: number
  broken: number
  running: boolean
  done: boolean
  error?: string
  startedAt?: number
  finishedAt?: number
}

export interface BatchRenameResult {
  path: string
  name: string
  ok: boolean
  newPath?: string
  error?: string
}

export class ApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function hasAccessToken() {
  return accessToken !== null
}

// A single in-flight refresh is shared by every request that discovers an
// expired token at the same moment. Without this, opening the app after a
// long idle fires one refresh per pending request and all but one of them
// fail against the rotated token.
async function refreshOnce(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
        })
        if (!res.ok) return false
        const body = await res.json()
        accessToken = body.tokens.accessToken
        return true
      } catch {
        return false
      } finally {
        // Cleared on the next tick so callers awaiting this promise all see
        // the same result before a new attempt can start.
        setTimeout(() => {
          refreshing = null
        }, 0)
      }
    })()
  }
  return refreshing
}

interface RequestOptions extends RequestInit {
  /** Skip the automatic retry after a refresh; used by the refresh call. */
  noRetry?: boolean
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { noRetry, ...init } = options
  const headers = new Headers(init.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (init.body && !(init.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  })

  if (res.status === 401 && !noRetry) {
    if (await refreshOnce()) {
      return request<T>(path, { ...options, noRetry: true })
    }
  }

  if (!res.ok) {
    let message = res.statusText
    let code: string | undefined
    try {
      const body = await res.json()
      if (body?.error) message = body.error
      code = body?.code
    } catch {
      /* a non-JSON error body is still an error */
    }
    throw new ApiError(res.status, message, code)
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

const json = (body: unknown) => JSON.stringify(body)

/** query builds a search string, skipping empty values so the URLs stay
 *  readable and the server sees "absent" rather than "empty". */
function query(params: Record<string, string | number | boolean | string[] | undefined>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '' || value === false) continue
    if (Array.isArray(value)) {
      if (value.length === 0) continue
      search.set(key, value.join(','))
    } else {
      search.set(key, String(value))
    }
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

export const api = {
  status: () => request<Status>('/status'),
  settings: () => request<RuntimeSettings>('/settings'),
  updateSettings: (body: Partial<RuntimeSettings>) =>
    request<RuntimeSettings>('/settings', { method: 'PUT', body: json(body) }),
  stats: () => request<Stats>('/stats'),
  me: () => request<User>('/me'),

  setup: (username: string, password: string) =>
    request<{ tokens: { accessToken: string }; user: User }>('/setup', {
      method: 'POST',
      body: json({ username, password }),
    }),

  login: (username: string, password: string) =>
    request<{ tokens: { accessToken: string }; user: User }>('/auth/login', {
      method: 'POST',
      body: json({ username, password }),
    }),

  refresh: refreshOnce,
  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  changeOwnPassword: (current: string, next: string) =>
    request<void>('/me/password', { method: 'POST', body: json({ current, new: next }) }),
  mySessions: () => request<Session[]>('/me/sessions'),
  revokeMySession: (id: string) => request<void>(`/me/sessions/${id}`, { method: 'DELETE' }),

  list: (path: string) => request<Listing>(`/fs/list?path=${encodeURIComponent(path)}`),
  localList: (path: string) => request<LocalListing>(`/local/list?path=${encodeURIComponent(path)}`),
  stat: (path: string) => request<Entry>(`/fs/stat?path=${encodeURIComponent(path)}`),
  mkdir: (path: string) => request<Entry>('/fs/mkdir', { method: 'POST', body: json({ path }) }),
  rename: (path: string, name: string) =>
    request<Entry>('/fs/rename', { method: 'POST', body: json({ path, name }) }),
  batchRename: (items: { path: string; name: string }[]) =>
    request<{ results: BatchRenameResult[]; renamed: number; failed: number }>('/fs/batch-rename', {
      method: 'POST',
      body: json({ items }),
    }),
  move: (path: string, to: string) =>
    request<Entry>('/fs/move', { method: 'POST', body: json({ path, to }) }),
  remove: (paths: string[]) =>
    request<void>('/fs/delete', { method: 'POST', body: json({ paths }) }),

  segments: (id: string) =>
    request<{ file: Entry; segments: { index: number; size: number; messageId: number }[] }>(
      `/files/${id}/segments`,
    ),

  downloadOptions: (id: string) => request<DownloadOptions>(`/files/${id}/download-options`),
  mediaLink: (id: string) => request<MediaLink>(`/files/${id}/link`),
  share: (id: string, body: { ttlSeconds?: number; segments?: boolean; label?: string } = {}) =>
    request<ShareResponse>(`/files/${id}/share`, { method: 'POST', body: json(body) }),
  shares: (all = false) => request<ShareRecord[]>(`/shares${query({ all })}`),
  revokeShare: (id: string) => request<void>(`/shares/${id}`, { method: 'DELETE' }),

  startDownload: (fileId: string, mode: DownloadMode) =>
    request<DownloadJob>('/downloads', { method: 'POST', body: json({ fileId, mode }) }),
  download: (id: string) => request<DownloadJob>(`/downloads/${id}`),
  reportDownload: (id: string, body: { downloaded?: number; status?: string; error?: string }) =>
    request<DownloadJob>(`/downloads/${id}/progress`, { method: 'POST', body: json(body) }),
  cancelDownload: (id: string) => request<void>(`/downloads/${id}`, { method: 'DELETE' }),

  transfers: (filter: TransferFilter = {}) => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return request<TransferListResponse>(
      `/transfers${query({
        kind: filter.kind,
        status: filter.status,
        source: filter.source,
        from: filter.from,
        to: filter.to,
        q: filter.q,
        limit: filter.limit,
        all: filter.all,
        todayStart: today.getTime(),
      })}`,
    )
  },
  transferSummary: (all = false) => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return request<TransferSummary>(
      `/transfers/summary${query({ all, todayStart: today.getTime() })}`,
    )
  },
  deleteTransfers: (body: {
    ids?: string[]
    kind?: 'upload' | 'download'
    statuses?: string[]
    before?: number
    all?: boolean
  }) => request<{ removed: number }>('/transfers', { method: 'DELETE', body: json(body) }),
  deleteTransfer: (kind: 'upload' | 'download', id: string) =>
    request<void>(`/transfers/${kind}/${id}`, { method: 'DELETE' }),

  beginUpload: (body: {
    path: string
    name: string
    size: number
    mime?: string
    overwrite?: boolean
  }) => request<UploadPlan>('/uploads', { method: 'POST', body: json(body) }),

  jobs: () => request<UploadJob[]>('/uploads'),
  job: (id: string) => request<UploadPlan>(`/uploads/${id}`),
  completeUpload: (id: string) => request<Entry>(`/uploads/${id}/complete`, { method: 'POST' }),
  cancelUpload: (id: string) => request<void>(`/uploads/${id}`, { method: 'DELETE' }),

  remoteUpload: (body: { url: string; path: string; name?: string; overwrite?: boolean }) =>
    request<UploadJob>('/uploads/remote', { method: 'POST', body: json(body) }),

  localUpload: (body: { sourcePath: string; path: string; name?: string; overwrite?: boolean }) =>
    request<UploadJob>('/uploads/local', { method: 'POST', body: json(body) }),

  telegramStatus: () => request<TelegramStatus>('/tg/status'),
  configureTelegram: (appId: number, appHash: string) =>
    request<TelegramStatus>('/tg/configure', { method: 'POST', body: json({ appId, appHash }) }),
  sendCode: (phone: string) =>
    request<{ delivery: string; codeLength?: number; alreadyAuthorized: boolean }>(
      '/tg/login/code',
      { method: 'POST', body: json({ phone }) },
    ),
  signIn: (code: string) =>
    request<{ needsPassword: boolean; passwordHint?: string }>('/tg/login/signin', {
      method: 'POST',
      body: json({ code }),
    }),
  submitTelegramPassword: (password: string) =>
    request<TelegramStatus>('/tg/login/password', { method: 'POST', body: json({ password }) }),
  telegramLogout: () => request<TelegramStatus>('/tg/logout', { method: 'POST' }),
  exportTelegramAccount: () => request<TelegramAccountExport>('/tg/account/export'),
  importTelegramAccount: (body: TelegramAccountExport) =>
    request<TelegramStatus>('/tg/account/import', { method: 'POST', body: json(body) }),

  channels: () =>
    request<{ channels: ChannelOption[]; selected: number }>('/tg/channels'),
  createChannel: (title: string) =>
    request<ChannelResult>('/tg/channels', { method: 'POST', body: json({ title }) }),
  selectChannel: (tgId: number, accessHash: number) =>
    request<ChannelResult>('/tg/channels/select', {
      method: 'POST',
      body: json({ tgId, accessHash }),
    }),

  telegramAccounts: () =>
    request<{ accounts: TelegramAccount[] }>('/tg/accounts'),
  addTelegramAccount: (body: {
    label: string
    appId: number
    appHash: string
    proxyUrl?: string
  }) =>
    request<{ id: string; status: TelegramStatus }>('/tg/accounts', {
      method: 'POST',
      body: json(body),
    }),
  updateTelegramAccount: (
    id: string,
    body: {
      label?: string
      enabled?: boolean
      uploadDailyQuota?: number
      downloadDailyQuota?: number
    },
  ) =>
    request<void>(`/tg/accounts/${id}`, { method: 'PATCH', body: json(body) }),
  deleteTelegramAccount: (id: string) =>
    request<void>(`/tg/accounts/${id}`, { method: 'DELETE' }),
  setTelegramAccountProxy: (id: string, proxyUrl: string) =>
    request<{ proxyUrl?: string }>(`/tg/accounts/${id}/proxy`, {
      method: 'PUT',
      body: json({ proxyUrl }),
    }),
  joinStorageChannel: (id: string) =>
    request<{ canPost: boolean }>(`/tg/accounts/${id}/join-channel`, { method: 'POST' }),
  accountChannels: (id: string) =>
    request<AccountChannels>(`/tg/accounts/${id}/channels`),
  linkAccountChannel: (id: string, tgId: number) =>
    request<{ canPost: boolean }>(`/tg/accounts/${id}/channel`, {
      method: 'POST',
      body: json({ tgId }),
    }),
  checkAccountChannel: (id: string) =>
    request<{ channel: ChannelOption; usable: boolean }>(`/tg/accounts/${id}/channel/check`, {
      method: 'POST',
    }),
  accountSendCode: (id: string, phone: string) =>
    request<{ delivery: string; codeLength?: number; alreadyAuthorized: boolean }>(
      `/tg/accounts/${id}/login/code`,
      { method: 'POST', body: json({ phone }) },
    ),
  accountSignIn: (id: string, code: string) =>
    request<{ needsPassword: boolean; passwordHint?: string }>(
      `/tg/accounts/${id}/login/signin`,
      { method: 'POST', body: json({ code }) },
    ),
  accountSubmitPassword: (id: string, password: string) =>
    request<TelegramStatus>(`/tg/accounts/${id}/login/password`, {
      method: 'POST',
      body: json({ password }),
    }),

  users: () => request<User[]>('/users'),
  permissionCatalog: () =>
    request<{ all: Perm[]; userDefault: Perm[]; adminNote: string }>('/users/permissions'),
  createUser: (body: {
    username: string
    password: string
    role: Role
    perms?: Perm[]
    scopePath?: string
    quotaBytes?: number
    note?: string
  }) => request<User>('/users', { method: 'POST', body: json(body) }),
  updateUser: (
    id: string,
    body: {
      enabled?: boolean
      perms?: Perm[]
      scopePath?: string
      quotaBytes?: number
      note?: string
    },
  ) => request<User>(`/users/${id}`, { method: 'PATCH', body: json(body) }),
  deleteUser: (id: string) => request<void>(`/users/${id}`, { method: 'DELETE' }),
  setUserPassword: (id: string, password: string) =>
    request<void>(`/users/${id}/password`, { method: 'POST', body: json({ password }) }),
  setUserRole: (id: string, role: Role) =>
    request<void>(`/users/${id}/role`, { method: 'POST', body: json({ role }) }),
  userSessions: (id: string) => request<Session[]>(`/users/${id}/sessions`),
  revokeUserSession: (id: string, sid: string) =>
    request<void>(`/users/${id}/sessions/${sid}`, { method: 'DELETE' }),
  revokeUserSessions: (id: string) =>
    request<void>(`/users/${id}/sessions/revoke-all`, { method: 'POST' }),

  audit: (params: { actor?: string; action?: string; from?: number; to?: number; q?: string; limit?: number } = {}) =>
    request<AuditEntry[]>(`/audit${query(params)}`),

  cache: () => request<CacheStatus>('/cache'),
  purgeCache: () => request<{ freed: number }>('/cache/purge', { method: 'POST' }),

  rebuildIndex: () => request<IndexStatus>('/index/rebuild', { method: 'POST' }),
  indexStatus: () => request<IndexStatus>('/index/status'),

  /** The caller's own installed plugins. Plugins are owned per account, so
   *  this is never anybody else's list and needs no id to say so. */
  plugins: () => request<PluginStatus[]>('/plugins/'),
  pluginStore: (q = '') => request<PluginStoreIndex>(`/plugins/store${query({ q })}`),
  pluginUpdates: (refresh = false) =>
    request<PluginUpdateReport>(`/plugins/updates${query({ refresh: refresh ? '1' : '' })}`),
  inspectPlugin: (body: { manifestUrl: string; manifestDigest?: string }) =>
    request<PluginInspection>('/plugins/inspect', { method: 'POST', body: json(body) }),
  installPlugin: (inspectionId: string) =>
    request<PluginStatus>('/plugins/install', {
      method: 'POST',
      body: json({ inspectionId, confirm: true }),
    }),
  setPluginEnabled: (id: string, enabled: boolean) =>
    request<PluginStatus>(`/plugins/${encodeURIComponent(id)}/enable`, {
      method: 'POST',
      body: json({ enabled }),
    }),
  uninstallPlugin: (id: string) =>
    request<void>(`/plugins/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  pluginSettings: (id: string) =>
    request<Record<string, unknown>>(`/plugins/${encodeURIComponent(id)}/settings`),
  updatePluginSettings: (id: string, settings: Record<string, unknown>) =>
    request<void>(`/plugins/${encodeURIComponent(id)}/settings`, {
      method: 'PUT',
      body: json(settings),
    }),
}

/** rawUrl builds a direct link to a file's bytes, for <video> and downloads. */
export function rawUrl(id: string, download = false) {
  return `/api/files/${id}/raw${download ? '?download=1' : ''}`
}

/** segmentRawUrl is one stored segment as its own object, which is what the
 *  split-download mode fetches. */
export function segmentRawUrl(id: string, index: number, token?: string) {
  const suffix = token ? `?download=1&t=${encodeURIComponent(token)}` : '?download=1'
  return `/api/files/${id}/segments/${index}/raw${suffix}`
}

/** currentToken exposes the access token for the few places that need to
 *  authenticate outside the fetch wrapper, such as the EventSource polyfill. */
export function currentToken() {
  return accessToken
}

/** can reports whether an account holds a permission. Admins hold everything,
 *  which the server also enforces; this only decides what to render. */
export function can(user: User | null, perm: Perm): boolean {
  if (!user) return false
  if (user.role === 'admin') return true
  return Array.isArray(user.perms) && user.perms.includes(perm)
}

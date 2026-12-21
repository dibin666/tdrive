import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  api,
  setAccessToken,
  type PluginStatus,
  type Stats,
  type Status,
  type TransferSummary,
  type User,
} from '../lib/api'
import { events } from '../lib/events'

type Theme = 'light' | 'dark'
export type QuickFileAction = 'upload' | 'mkdir' | 'remote'

interface AppState {
  ready: boolean
  status: Status | null
  user: User | null
  stats: Stats | null
  transferSummary: TransferSummary | null
  theme: Theme
  plugins: PluginStatus[]
  pendingFileAction: QuickFileAction | null
  requestFileAction: (action: QuickFileAction) => void
  consumeFileAction: () => void
  refreshPlugins: () => Promise<void>
  refreshStats: () => Promise<void>
  refreshTransferSummary: () => Promise<void>
  toggleTheme: () => void
  refreshStatus: () => Promise<void>
  signIn: (username: string, password: string) => Promise<void>
  completeSetup: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AppContext = createContext<AppState | null>(null)

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [transferSummary, setTransferSummary] = useState<TransferSummary | null>(null)
  const [plugins, setPlugins] = useState<PluginStatus[]>([])
  const [pendingFileAction, setPendingFileAction] = useState<QuickFileAction | null>(null)
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.status())
    } catch {
      /* server unreachable */
    }
  }, [])

  const refreshPlugins = useCallback(async () => {
    try {
      setPlugins(await api.plugins())
    } catch {
      setPlugins([])
    }
  }, [])

  const refreshStats = useCallback(async () => {
    try {
      setStats(await api.stats())
    } catch {
      /* optional shell readout */
    }
  }, [])

  const refreshTransferSummary = useCallback(async () => {
    try {
      setTransferSummary(await api.transferSummary())
    } catch {
      /* optional shell badge */
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      await refreshStatus()
      if (await api.refresh()) {
        try {
          const me = await api.me()
          if (!cancelled) setUser(me)
          if (!cancelled) {
            await Promise.all([refreshPlugins(), refreshStats(), refreshTransferSummary()])
          }
        } catch {
          setAccessToken(null)
        }
      }
      if (!cancelled) setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [refreshStatus, refreshPlugins, refreshStats, refreshTransferSummary])

  // Keep Telegram state, storage stats and sidebar transfer badge in sync via SSE.
  useEffect(() => {
    if (!user) return
    let summaryTimer: number | undefined
    let statsTimer: number | undefined

    const scheduleSummary = () => {
      if (summaryTimer !== undefined) return
      summaryTimer = window.setTimeout(() => {
        summaryTimer = undefined
        void refreshTransferSummary()
      }, 900)
    }

    const scheduleStats = () => {
      if (statsTimer !== undefined) return
      statsTimer = window.setTimeout(() => {
        statsTimer = undefined
        void refreshStats()
        void api.me().then(setUser).catch(() => {})
      }, 1200)
    }

    const unsubscribe = events.subscribe((event) => {
      if (event.type === 'telegram') {
        setStatus((prev) => (prev ? { ...prev, telegram: event.data as Status['telegram'] } : prev))
      } else if (event.type === 'upload' || event.type === 'download') {
        scheduleSummary()
      } else if (event.type === 'tree') {
        scheduleStats()
      }
    })

    return () => {
      unsubscribe()
      window.clearTimeout(summaryTimer)
      window.clearTimeout(statsTimer)
    }
  }, [user, refreshStats, refreshTransferSummary])

  const refreshTimer = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!user) return
    refreshTimer.current = window.setInterval(() => {
      void api.refresh()
    }, 10 * 60 * 1000)
    return () => window.clearInterval(refreshTimer.current)
  }, [user])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark'
      document.documentElement.classList.toggle('dark', next === 'dark')
      try {
        localStorage.setItem('tdrive.theme', next)
      } catch {
        /* private browsing */
      }
      return next
    })
  }, [])

  const requestFileAction = useCallback((action: QuickFileAction) => {
    setPendingFileAction(action)
  }, [])

  const consumeFileAction = useCallback(() => {
    setPendingFileAction(null)
  }, [])

  const signIn = useCallback(
    async (username: string, password: string) => {
      const res = await api.login(username, password)
      setAccessToken(res.tokens.accessToken)
      setUser(res.user)
      await Promise.all([refreshStatus(), refreshPlugins(), refreshStats(), refreshTransferSummary()])
    },
    [refreshStatus, refreshPlugins, refreshStats, refreshTransferSummary],
  )

  const completeSetup = useCallback(
    async (username: string, password: string) => {
      const res = await api.setup(username, password)
      setAccessToken(res.tokens.accessToken)
      setUser(res.user)
      await Promise.all([refreshStatus(), refreshStats(), refreshTransferSummary()])
    },
    [refreshStatus, refreshStats, refreshTransferSummary],
  )

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setAccessToken(null)
      setUser(null)
      setStats(null)
      setTransferSummary(null)
      setPlugins([])
      events.stop()
      await refreshStatus()
    }
  }, [refreshStatus])

  const value = useMemo<AppState>(
    () => ({
      ready,
      status,
      user,
      stats,
      transferSummary,
      plugins,
      pendingFileAction,
      requestFileAction,
      consumeFileAction,
      refreshPlugins,
      refreshStats,
      refreshTransferSummary,
      theme,
      toggleTheme,
      refreshStatus,
      signIn,
      completeSetup,
      signOut,
    }),
    [
      ready,
      status,
      user,
      stats,
      transferSummary,
      plugins,
      pendingFileAction,
      requestFileAction,
      consumeFileAction,
      refreshPlugins,
      refreshStats,
      refreshTransferSummary,
      theme,
      toggleTheme,
      refreshStatus,
      signIn,
      completeSetup,
      signOut,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useRoute() {
  const [path, setPath] = useState(() => window.location.pathname)

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((to: string, replace = false) => {
    if (replace) window.history.replaceState(null, '', to)
    else window.history.pushState(null, '', to)
    setPath(to)
  }, [])

  return { path, navigate }
}

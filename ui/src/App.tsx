import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { AppProvider, useApp, useRoute } from './app/context'
import { ContextMenuHost, closeContextMenu } from './components/ContextMenu'
import { Shell, type Nav } from './components/Shell'
import { ConfirmHost, Spinner, ToastHost } from './components/primitives'
import { Files } from './routes/Files'
import { Login } from './routes/Login'
import { PluginList, PluginView } from './routes/Plugins'
import { Setup } from './routes/Setup'
import { Settings } from './routes/settings'
import { Transfers } from './routes/Transfers'

export default function App() {
  return (
    <AppProvider>
      <Router />
      <ContextMenuHost />
      <ConfirmHost />
      <ToastHost />
    </AppProvider>
  )
}

function parseDrivePath(routePath: string): string {
  try {
    return decodeURI(routePath.replace(/^\/files/, '')) || '/'
  } catch {
    return routePath.replace(/^\/files/, '') || '/'
  }
}

function isFilesRoute(routePath: string): boolean {
  return (
    !routePath.startsWith('/transfers') &&
    !routePath.startsWith('/settings') &&
    routePath !== '/plugin' &&
    !routePath.startsWith('/plugin/')
  )
}

function Router() {
  const { ready, status, user } = useApp()
  const { path, navigate } = useRoute()

  const [lastDrivePath, setLastDrivePath] = useState<string>(() =>
    isFilesRoute(window.location.pathname) ? parseDrivePath(window.location.pathname) : '/',
  )

  const needsWizard = status?.needsSetup

  useEffect(() => {
    closeContextMenu()
  }, [path])

  useEffect(() => {
    if (!ready) return
    if (path === '/') navigate(user ? '/files' : '/login', true)
    else if (user && path === '/login') navigate('/files', true)
  }, [ready, path, user, navigate])

  useEffect(() => {
    if (!user) {
      setLastDrivePath('/')
      return
    }
    if (isFilesRoute(path) && path !== '/' && path !== '/login') {
      setLastDrivePath(parseDrivePath(path))
    }
  }, [path, user])

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--shell)]">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (!user && !status?.needsSetup) {
    return <Login />
  }
  if (user && path === '/login') {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--shell)]">
        <Spinner className="size-6" />
      </div>
    )
  }
  if (needsWizard) {
    return <Setup />
  }

  let active: Nav = 'files'
  let pluginId: string | null = null
  if (path.startsWith('/transfers')) {
    active = 'transfers'
  } else if (path.startsWith('/settings')) {
    active = 'settings'
  } else if (path === '/plugin') {
    active = 'plugins'
  } else if (path.startsWith('/plugin/')) {
    pluginId = decodeURIComponent(path.slice('/plugin/'.length))
    active = `plugin:${pluginId}`
  }

  const drivePath = active === 'files' ? parseDrivePath(path) : lastDrivePath
  const filesHref = `/files${drivePath === '/' ? '' : drivePath}`

  return (
    <Shell active={active} path={drivePath} filesHref={filesHref} onNavigate={navigate}>
      {/* Keep Files mounted and laid out across tab switches so opened columns,
          collapsed layers, preview split layout, and scroll positions persist
          until a browser reload. */}
      <div
        aria-hidden={active !== 'files'}
        inert={active !== 'files'}
        className={clsx(
          'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          active !== 'files' && 'pointer-events-none invisible absolute inset-0 -z-10',
        )}
      >
        <Files path={drivePath} active={active === 'files'} onNavigate={navigate} />
      </div>

      {active === 'transfers' && <Transfers />}
      {active === 'settings' && <Settings onNavigate={navigate} />}
      {active === 'plugins' && <PluginList onNavigate={navigate} />}
      {pluginId !== null && <PluginView id={pluginId} onNavigate={navigate} />}
    </Shell>
  )
}

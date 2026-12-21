import { useEffect } from 'react'
import { AppProvider, useApp, useRoute } from './app/context'
import { ContextMenuHost, closeContextMenu } from './components/ContextMenu'
import { Shell } from './components/Shell'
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

function Router() {
  const { ready, status, user } = useApp()
  const { path, navigate } = useRoute()

  const needsWizard = status?.needsSetup

  useEffect(() => {
    closeContextMenu()
  }, [path])

  useEffect(() => {
    if (!ready) return
    if (path === '/') navigate(user ? '/files' : '/login', true)
    else if (user && path === '/login') navigate('/files', true)
  }, [ready, path, user, navigate])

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

  if (path.startsWith('/transfers')) {
    return (
      <Shell active="transfers" path="/" onNavigate={navigate}>
        <Transfers />
      </Shell>
    )
  }
  if (path.startsWith('/settings')) {
    return (
      <Shell active="settings" path="/" onNavigate={navigate}>
        <Settings onNavigate={navigate} />
      </Shell>
    )
  }

  if (path === '/plugin') {
    return (
      <Shell active="plugins" path="/" onNavigate={navigate}>
        <PluginList onNavigate={navigate} />
      </Shell>
    )
  }
  if (path.startsWith('/plugin/')) {
    const id = decodeURIComponent(path.slice('/plugin/'.length))
    return (
      <Shell active={`plugin:${id}`} path="/" onNavigate={navigate}>
        <PluginView id={id} onNavigate={navigate} />
      </Shell>
    )
  }

  const drivePath = decodeURI(path.replace(/^\/files/, '')) || '/'
  return (
    <Shell active="files" path={drivePath} onNavigate={navigate}>
      <Files path={drivePath} onNavigate={navigate} />
    </Shell>
  )
}

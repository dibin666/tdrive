import { useState } from 'react'
import { Eye, EyeOff, Moon, Sun } from 'lucide-react'
import { useApp } from '../app/context'
import { BrandMark } from '../components/icons'
import { Button, Field, Input } from '../components/primitives'
import { StatusDot } from './settings/shared'

/**
 * Google Sign-In inspired two-column 28px-rounded card.
 */
export function Login() {
  const { signIn, status, theme, toggleTheme } = useApp()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!username.trim() || !password) {
      setError('请输入用户名和密码')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await signIn(username.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  const tgState = status?.telegram.state
  const tgTone =
    tgState === 'ready'
      ? 'ok'
      : tgState === 'connecting'
        ? 'busy'
        : tgState === 'error'
          ? 'error'
          : 'idle'
  const tgLabel =
    tgState === 'ready'
      ? status?.channelTitle
        ? `Telegram 存储已连接 · ${status.channelTitle}`
        : 'Telegram 存储已连接'
      : tgState === 'connecting'
        ? 'Telegram 正在建立连接…'
        : tgState === 'error'
          ? 'Telegram 连接异常'
          : 'Telegram 存储待配置'

  const isDark = theme === 'dark'

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-[#f0f4f9] px-4 py-10 dark:bg-[#1b1b1b]">
      <div className="w-full max-w-[840px] rise-in">
        <div className="grid gap-8 rounded-[28px] border border-[var(--line)] bg-[var(--surface)] p-7 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_4px_16px_rgba(0,0,0,0.04)] sm:p-10 md:grid-cols-[1fr_1.08fr] md:gap-12 dark:shadow-[0_4px_24px_rgba(0,0,0,0.35)]">
          {/* Left column: Brand & Context */}
          <div className="flex flex-col justify-between gap-6">
            <div>
              <BrandMark size={40} />
              <h1 className="mt-5 text-[32px] font-normal leading-tight tracking-tight text-[var(--ink)]">
                登录
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--muted)]">
                使用你的 TDrive 账号继续访问网盘。此凭据同时适用于 WebDAV 客户端挂载。
              </p>
            </div>

            {status && (
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-[var(--sunk)] px-3.5 py-1.5 text-xs text-[var(--muted)]">
                <StatusDot tone={tgTone} />
                <span className="truncate">{tgLabel}</span>
              </div>
            )}
          </div>

          {/* Right column: Credentials form */}
          <form className="flex flex-col justify-between gap-6" onSubmit={submit}>
            <div className="space-y-4">
              <Field label="用户名">
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="输入你的用户名"
                  autoComplete="username"
                  autoFocus
                  className="!h-11"
                />
              </Field>

              <Field label="密码" error={error ?? undefined}>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入密码"
                    autoComplete="current-password"
                    className="!h-11 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[var(--faint)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[var(--faint)]">私人云盘 · 会话安全加密</span>
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                className="h-10 min-w-[104px] px-6"
              >
                登录
              </Button>
            </div>
          </form>
        </div>

        {/* Subtle footer bar below card */}
        <div className="mt-4 flex items-center justify-between px-3 text-xs text-[var(--faint)]">
          <span>TDrive</span>
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
            <span>{isDark ? '浅色模式' : '深色模式'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

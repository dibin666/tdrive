import type { ReactNode } from 'react'
import clsx from 'clsx'

/** Section is the clean Material 3 outlined card every settings block sits in. */
export function Section({
  icon,
  title,
  description,
  actions,
  children,
  className,
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={clsx(
        'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-5.5',
        className,
      )}
    >
      <header className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {icon && <span className="mt-0.5 shrink-0 text-[var(--muted)]">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-medium text-[var(--ink)]">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="shrink-0">{actions}</div>}
      </header>
      {children}
    </section>
  )
}

export function Stat({
  label,
  value,
  hint,
  accent,
}: {
  label: string
  value: string
  hint?: string
  accent?: boolean
}) {
  return (
    <div className="rounded-xl bg-[var(--sunk)] px-3.5 py-3">
      <div className="text-xs text-[var(--faint)]">{label}</div>
      <div
        className={clsx(
          'mt-1 text-lg font-normal tabular-nums',
          accent ? 'text-[var(--primary)]' : 'text-[var(--ink)]',
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-[var(--faint)]">{hint}</div>}
    </div>
  )
}

export function Line({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="shrink-0 text-[var(--muted)]">{label}</span>
      <span className="min-w-0 truncate text-right text-[var(--ink)]">{value}</span>
    </div>
  )
}

export function StatusDot({ tone }: { tone: 'ok' | 'warn' | 'error' | 'idle' | 'busy' }) {
  const colours: Record<string, string> = {
    ok: 'bg-[var(--color-success)]',
    warn: 'bg-[var(--color-warn)]',
    error: 'bg-[var(--color-danger)]',
    idle: 'bg-[var(--faint)]',
    busy: 'bg-[var(--primary)] animate-pulse',
  }
  return (
    <span className="relative flex size-2.5 shrink-0">
      {tone === 'ok' && (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--color-success)] opacity-35" />
      )}
      <span className={clsx('relative inline-flex size-2.5 rounded-full', colours[tone])} />
    </span>
  )
}

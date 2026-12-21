import clsx from 'clsx'
import { Check, Loader2, Minus, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'

type Variant = 'primary' | 'tonal' | 'outline' | 'ghost' | 'danger' | 'danger-solid'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md'
  loading?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'outline',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={clsx(
        'btn',
        `btn-${variant}`,
        size === 'sm' && '!h-8 !px-3.5 text-[13px]',
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : icon}
      {children}
    </button>
  )
}

/** Circular Material 3 icon button used in toolbars and rows. */
export function IconButton({
  className,
  label,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        active
          ? 'bg-[var(--nav-active)] text-[var(--on-nav-active)]'
          : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]',
        className,
      )}
      aria-label={label}
      title={label}
      {...rest}
    />
  )
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={clsx('input', className)} {...rest} />
}

export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx('input cursor-pointer', className)} {...rest}>
      {children}
    </select>
  )
}

/** Authentic Material Design 3 Switch with check icon inside the ON thumb. */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  hint,
  align = 'left',
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label?: ReactNode
  hint?: ReactNode
  /** 'between' places label left and switch right (Google Settings card style). */
  align?: 'left' | 'between'
}) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={clsx(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition-colors',
        checked
          ? 'bg-[var(--primary)]'
          : 'border-[1.5px] border-[var(--outline)] bg-[var(--sunk-high)]',
      )}
    >
      <span
        className={clsx(
          'flex items-center justify-center rounded-full transition-all duration-150',
          checked
            ? 'size-[22px] translate-x-[20px] bg-[var(--on-primary)] text-[var(--primary)] shadow-sm'
            : 'size-4 translate-x-[2px] bg-[var(--outline)]',
        )}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
    </button>
  )

  if (align === 'between') {
    return (
      <label
        className={clsx(
          'flex items-center justify-between gap-4',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
      >
        {(label || hint) && (
          <span className="min-w-0">
            {label && <span className="block text-sm font-medium text-[var(--ink)]">{label}</span>}
            {hint && <span className="mt-0.5 block text-xs text-[var(--muted)]">{hint}</span>}
          </span>
        )}
        {control}
      </label>
    )
  }

  return (
    <label
      className={clsx(
        'flex items-start gap-3',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      )}
    >
      <span className="mt-0.5">{control}</span>
      {(label || hint) && (
        <span className="min-w-0">
          {label && <span className="block text-sm text-[var(--ink)]">{label}</span>}
          {hint && <span className="mt-0.5 block text-xs text-[var(--muted)]">{hint}</span>}
        </span>
      )}
    </label>
  )
}

/** Material 3 Checkbox with generous tap target on touch screens. */
export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  className,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: (next: boolean) => void
  label: string
  className?: string
}) {
  const on = checked || Boolean(indeterminate)
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={clsx(
        'flex size-9 shrink-0 cursor-pointer items-center justify-center sm:size-6',
        className,
      )}
    >
      <span
        className={clsx(
          'flex size-[17px] items-center justify-center rounded-[4px] border-[1.5px] transition-colors',
          on
            ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
            : 'border-[var(--outline)] bg-transparent hover:border-[var(--ink)]',
        )}
      >
        {indeterminate ? (
          <Minus size={11} strokeWidth={3} />
        ) : checked ? (
          <Check size={11} strokeWidth={3} />
        ) : null}
      </span>
    </button>
  )
}

/** Slider pairs a Material 3 range track with an exact numeric input. */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled,
  suffix,
  format,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (next: number) => void
  disabled?: boolean
  suffix?: string
  format?: (value: number) => ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="m3-range min-w-0 flex-1 disabled:cursor-not-allowed"
        />
        <div className="flex shrink-0 items-center gap-1.5">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            onChange={(e) => {
              const next = Number(e.target.value)
              if (Number.isFinite(next)) onChange(next)
            }}
            className="input w-22 !py-1.5 text-right tabular-nums"
          />
          {suffix && <span className="min-w-8 text-xs text-[var(--faint)]">{suffix}</span>}
        </div>
      </div>
      {format && <p className="text-xs text-[var(--muted)]">{format(value)}</p>}
    </div>
  )
}

/** Authentic Material 3 pill segmented button with active checkmark indicator. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T
  options: { value: T; label: ReactNode; count?: number }[]
  onChange: (next: T) => void
  className?: string
}) {
  return (
    <div
      className={clsx(
        'inline-flex h-8.5 shrink-0 items-center overflow-hidden rounded-full border border-[var(--line-strong)]',
        className,
      )}
      role="tablist"
    >
      {options.map((option, idx) => {
        const active = value === option.value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={clsx(
              'flex h-full cursor-pointer items-center gap-1.5 px-3.5 text-xs font-medium transition-colors',
              idx > 0 && 'border-l border-[var(--line-strong)]',
              active
                ? 'bg-[var(--nav-active)] text-[var(--on-nav-active)]'
                : 'text-[var(--muted)] hover:bg-[var(--sunk)] hover:text-[var(--ink)]',
            )}
          >
            {active && <Check size={13} strokeWidth={2.5} />}
            {option.label}
            {option.count !== undefined && (
              <span className="tabular-nums text-[11px] opacity-70">{option.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Material 3 Filter Chip with leading check icon when selected. */
export function Chip({
  active,
  onClick,
  children,
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  tone?: 'primary' | 'blue' | 'green' | 'purple' | 'neutral'
}) {
  return (
    <button
      type="button"
      data-on={active ? 'true' : 'false'}
      onClick={onClick}
      className="m3-filter-chip"
    >
      {active && <Check size={13} strokeWidth={2.5} />}
      {children}
    </button>
  )
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'sm:max-w-lg',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  width?: string
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/30 fade-in" onClick={onClose} aria-hidden />
      <div
        className={clsx(
          'relative flex w-full flex-col bg-[var(--surface-elevated)]',
          'max-h-[92vh] rounded-t-[24px] sheet-in',
          'sm:h-full sm:max-h-none sm:rounded-l-[20px] sm:rounded-tr-none sm:border-l sm:border-[var(--line)] sm:slide-in-right',
          width,
        )}
        style={{ boxShadow: 'var(--elev-3)' }}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-normal text-[var(--ink)]">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-[var(--muted)]">{description}</p>}
          </div>
          <IconButton label="关闭" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex justify-end gap-2 border-t border-[var(--line)] px-6 py-3.5 pb-safe">
            {footer}
          </footer>
        )}
      </div>
    </div>
  )
}

export function Meter({
  value,
  max,
  label,
  caption,
  tone = 'primary',
}: {
  value: number
  max: number
  label?: ReactNode
  caption?: ReactNode
  tone?: 'primary' | 'danger'
}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const critical = tone === 'danger' || pct >= 90
  return (
    <div className="space-y-1.5">
      {(label || caption) && (
        <div className="flex items-baseline justify-between gap-2 text-xs">
          {label && <span className="text-[var(--muted)]">{label}</span>}
          {caption && <span className="font-medium tabular-nums text-[var(--ink)]">{caption}</span>}
        </div>
      )}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--selected)]">
        <div
          className={clsx(
            'h-full rounded-full transition-[width] duration-300',
            critical ? 'bg-[var(--color-danger)]' : 'bg-[var(--primary)]',
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs text-[var(--color-danger)]">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-[var(--faint)]">{hint}</p>
      ) : null}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 size={18} className={clsx('animate-spin text-[var(--primary)]', className)} />
}

/** Material 3 Dialog (28px rounded card on desktop, sheet on mobile). */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-md',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  width?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previousActiveElement = document.activeElement as HTMLElement | null

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)

    const timer = setTimeout(() => {
      const container = ref.current
      if (!container) return
      const autoFocusEl = container.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      if (autoFocusEl) {
        autoFocusEl.focus()
      } else {
        const firstInput = container.querySelector<HTMLElement>(
          'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
        )
        if (firstInput) {
          firstInput.focus()
        } else {
          const firstFocusable = container.querySelector<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"]), a[href]',
          )
          firstFocusable?.focus()
        }
      }
    }, 30)

    return () => {
      document.removeEventListener('keydown', onKey)
      clearTimeout(timer)
      if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
        previousActiveElement.focus()
      }
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-black/32 fade-in" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        className={clsx(
          'dialog-panel relative max-h-[90vh] w-full overflow-y-auto p-6',
          'rounded-b-none sm:rounded-[28px] sheet-in sm:rise-in',
          width,
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-[20px] font-normal leading-snug text-[var(--ink)]">{title}</h2>
            {description && (
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">{description}</p>
            )}
          </div>
          <IconButton label="关闭" onClick={onClose} className="-mr-1.5 -mt-1">
            <X size={18} />
          </IconButton>
        </div>
        {children && <div className="mt-5">{children}</div>}
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

/**
 * Global Material 3 Confirmation Dialog replacing native browser window.confirm().
 */
export interface ConfirmOptions {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (accepted: boolean) => void
}

const confirmListeners = new Set<(req: ConfirmRequest) => void>()

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const req: ConfirmRequest = { ...options, resolve }
    if (confirmListeners.size === 0) {
      resolve(window.confirm(options.description ? `${options.title}\n\n${options.description}` : options.title))
      return
    }
    confirmListeners.forEach((fn) => fn(req))
  })
}

export function ConfirmHost() {
  const [current, setCurrent] = useState<ConfirmRequest | null>(null)

  useEffect(() => {
    const handler = (req: ConfirmRequest) => setCurrent(req)
    confirmListeners.add(handler)
    return () => {
      confirmListeners.delete(handler)
    }
  }, [])

  const finish = (accepted: boolean) => {
    if (!current) return
    const { resolve } = current
    setCurrent(null)
    resolve(accepted)
  }

  return (
    <Modal
      open={current !== null}
      onClose={() => finish(false)}
      title={current?.title ?? ''}
      description={current?.description}
      width="max-w-sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => finish(false)}>
            {current?.cancelLabel ?? '取消'}
          </Button>
          <Button
            variant={current?.danger ? 'danger-solid' : 'primary'}
            onClick={() => finish(true)}
            data-autofocus
          >
            {current?.confirmLabel ?? '确定'}
          </Button>
        </>
      }
    />
  )
}

/** Material 3 Snackbar / Toast. */
export interface ToastMessage {
  id: number
  text: string
  tone: 'info' | 'error' | 'success'
}

let toastId = 0
const toastListeners = new Set<(t: ToastMessage) => void>()

export function toast(text: string, tone: ToastMessage['tone'] = 'info') {
  const message = { id: ++toastId, text, tone }
  toastListeners.forEach((fn) => fn(message))
}

export function ToastHost() {
  const [items, setItems] = useState<ToastMessage[]>([])

  useEffect(() => {
    const push = (t: ToastMessage) => {
      setItems((prev) => [...prev.slice(-3), t])
      setTimeout(
        () => setItems((prev) => prev.filter((i) => i.id !== t.id)),
        t.tone === 'error' ? 6500 : 3500,
      )
    }
    toastListeners.add(push)
    return () => {
      toastListeners.delete(push)
    }
  }, [])

  if (items.length === 0) return null

  return (
    <div className="pointer-events-none fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-[80] w-full max-w-md -translate-x-1/2 space-y-2 px-4 md:bottom-5 md:left-6 md:translate-x-0">
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          style={{
            background: 'var(--snackbar-bg)',
            color: 'var(--snackbar-ink)',
            boxShadow: 'var(--elev-2)',
          }}
          className="rise-in pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13.5px]"
        >
          <span
            className={clsx(
              'size-2 shrink-0 rounded-full',
              item.tone === 'error'
                ? 'bg-[#f28b82] dark:bg-[#d93025]'
                : item.tone === 'success'
                  ? 'bg-[#81c995] dark:bg-[#188038]'
                  : 'bg-[#a8c7fa] dark:bg-[#0b57d0]',
            )}
          />
          <span className="min-w-0 flex-1 break-words">{item.text}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
            className="shrink-0 rounded-full p-1 opacity-70 hover:opacity-100"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Material 3 linear determinate progress bar. */
export function Progress({ value, className }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div
      className={clsx('h-1 w-full overflow-hidden rounded-full bg-[var(--selected)]', className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-[var(--sunk)] text-[var(--faint)]">
        {icon}
      </div>
      <h3 className="text-base font-medium text-[var(--ink)]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--muted)]">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

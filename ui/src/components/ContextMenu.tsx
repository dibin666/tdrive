import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { isCoarsePointer } from '../lib/gestures'

/**
 * Single unified Google Material 3 Menu & ContextMenu system for the entire app.
 *
 * Only ONE menu can ever be open globally across the WebUI — opening a context
 * menu on a file row, a user row, a transfer row, the sort button, or the
 * sidebar "+ 新建 / 上传" FAB automatically replaces any previously open menu.
 * On touch devices the identical item list renders as a clean Material 3 bottom
 * sheet.
 */

export interface MenuItem {
  id: string
  label: ReactNode
  icon?: ReactNode
  /** Right-aligned shortcut hint or active indicator. */
  hint?: ReactNode
  active?: boolean
  onSelect?: () => void
  disabled?: boolean
  danger?: boolean
  /** Draws a subtle hairline divider above this item. */
  separated?: boolean
  hidden?: boolean
}

export interface MenuPosition {
  x: number
  y: number
}

interface GlobalMenuState {
  open: boolean
  position: MenuPosition
  alignRight?: boolean
  items: MenuItem[]
  title?: string
}

const CLOSED: GlobalMenuState = { open: false, position: { x: 0, y: 0 }, items: [] }

type MenuListener = (state: GlobalMenuState) => void
const menuListeners = new Set<MenuListener>()
let currentMenu: GlobalMenuState = CLOSED

function setGlobalMenu(next: GlobalMenuState) {
  currentMenu = next
  menuListeners.forEach((fn) => fn(next))
}

/** Open the unified menu at an arbitrary pointer coordinate (right-click / long-press). */
export function openContextMenu(position: MenuPosition, items: MenuItem[], title?: string) {
  const visible = items.filter((item) => !item.hidden)
  if (visible.length === 0) return
  setGlobalMenu({ open: true, position, items: visible, title })
}

/** Open the unified menu anchored cleanly underneath a trigger button. */
export function openAnchorMenu(
  anchor: HTMLElement,
  items: MenuItem[],
  options?: { title?: string; align?: 'left' | 'right' },
) {
  const visible = items.filter((item) => !item.hidden)
  if (visible.length === 0) return
  const rect = anchor.getBoundingClientRect()
  const alignRight = options?.align === 'right'
  setGlobalMenu({
    open: true,
    position: {
      x: alignRight ? rect.right : rect.left,
      y: rect.bottom + 6,
    },
    alignRight,
    items: visible,
    title: options?.title,
  })
}

export function closeContextMenu() {
  if (!currentMenu.open) return
  setGlobalMenu(CLOSED)
}

/** Single global menu host mounted once at the root in App.tsx. */
export function ContextMenuHost() {
  const [state, setState] = useState<GlobalMenuState>(currentMenu)
  const ref = useRef<HTMLDivElement>(null)
  const [coarse, setCoarse] = useState(false)
  const [placed, setPlaced] = useState<MenuPosition>(state.position)
  const [activeIndex, setActiveIndex] = useState(-1)

  useEffect(() => {
    menuListeners.add(setState)
    return () => {
      menuListeners.delete(setState)
    }
  }, [])

  useEffect(() => {
    if (state.open) {
      setCoarse(isCoarsePointer())
      setActiveIndex(-1)
    }
  }, [state.open, state.position, state.items])

  useLayoutEffect(() => {
    if (!state.open || coarse) return
    const node = ref.current
    if (!node) return

    const { width, height } = node.getBoundingClientRect()
    const margin = 10
    let x = state.alignRight ? state.position.x - width : state.position.x
    let y = state.position.y
    if (x + width + margin > window.innerWidth) x = Math.max(margin, window.innerWidth - width - margin)
    if (x < margin) x = margin
    if (y + height + margin > window.innerHeight) {
      y = Math.max(margin, state.position.y - height - (state.alignRight !== undefined ? 42 : 0))
    }
    setPlaced({ x, y })
  }, [state.open, state.position, state.alignRight, state.items, coarse])

  useEffect(() => {
    if (!state.open) return

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeContextMenu()
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((prev) => {
          const step = e.key === 'ArrowDown' ? 1 : -1
          let next = prev
          for (let i = 0; i < state.items.length; i++) {
            next = (next + step + state.items.length) % state.items.length
            if (!state.items[next].disabled) return next
          }
          return prev
        })
        return
      }
      if (e.key === 'Enter' && activeIndex >= 0) {
        e.preventDefault()
        const item = state.items[activeIndex]
        if (item && !item.disabled) {
          closeContextMenu()
          item.onSelect?.()
        }
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeContextMenu()
    }

    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', closeContextMenu)
    window.addEventListener('blur', closeContextMenu)
    window.addEventListener('scroll', closeContextMenu, true)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', closeContextMenu)
      window.removeEventListener('blur', closeContextMenu)
      window.removeEventListener('scroll', closeContextMenu, true)
    }
  }, [state.open, state.items, activeIndex])

  if (!state.open || state.items.length === 0) return null

  const body = (
    <>
      {state.title && (
        <div className="truncate border-b border-[var(--line)] px-3.5 py-2 text-[11.5px] font-medium text-[var(--faint)]">
          {state.title}
        </div>
      )}
      <div className={clsx(coarse ? 'py-1.5' : 'py-1.5')}>
        {state.items.map((item, index) => (
          <div key={item.id}>
            {item.separated && <div className="my-1.5 h-px bg-[var(--line)]" />}
            <button
              type="button"
              disabled={item.disabled}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => {
                if (item.disabled) return
                closeContextMenu()
                item.onSelect?.()
              }}
              className={clsx(
                'flex w-full cursor-pointer items-center gap-3 text-left transition-colors',
                coarse ? 'px-5 py-3 text-[15px]' : 'px-3.5 py-2 text-[13.5px]',
                item.disabled
                  ? 'cursor-not-allowed text-[var(--faint)] opacity-55'
                  : item.danger
                    ? 'text-[var(--color-danger)] hover:bg-[var(--danger-soft)]'
                    : item.active
                      ? 'bg-[var(--selected-soft)] font-medium text-[var(--primary)]'
                      : 'text-[var(--ink)] hover:bg-[var(--sunk)]',
                !coarse &&
                  activeIndex === index &&
                  !item.disabled &&
                  !item.active &&
                  (item.danger ? 'bg-[var(--danger-soft)]' : 'bg-[var(--sunk)]'),
              )}
            >
              {item.icon && (
                <span
                  className={clsx(
                    'flex shrink-0 items-center',
                    item.danger
                      ? 'text-[var(--color-danger)]'
                      : item.active
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)]',
                  )}
                >
                  {item.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.hint && (
                <span className="shrink-0 font-[family-name:var(--font-mono)] text-[11px] text-[var(--faint)]">
                  {item.hint}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>
    </>
  )

  if (coarse) {
    return createPortal(
      <div
        className="fixed inset-0 z-[75] flex items-end"
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="absolute inset-0 bg-black/32 fade-in" onClick={closeContextMenu} aria-hidden />
        <div
          ref={ref}
          className="relative w-full rounded-t-[24px] bg-[var(--surface-elevated)] pb-safe sheet-in"
          style={{ boxShadow: 'var(--elev-3)' }}
        >
          <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-[var(--line-strong)]" />
          {body}
        </div>
      </div>,
      document.body,
    )
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: placed.x,
        top: placed.y,
        boxShadow: 'var(--elev-2)',
      }}
      className="fade-in fixed z-[75] min-w-[13rem] max-w-[18rem] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-elevated)]"
    >
      {body}
    </div>,
    document.body,
  )
}

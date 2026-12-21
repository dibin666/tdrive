import { useId } from 'react'
import clsx from 'clsx'
import { kindOf } from '../lib/format'

/**
 * BrandMark combines a minimalist cloud-storage silhouette with a Telegram
 * paper plane, rendered with clean geometry that stays sharp from 16px favicon
 * up to large hero cards in both light and dark themes.
 */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  const gradId = useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={clsx('shrink-0', className)}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="6" x2="28" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#2AABEE" />
          <stop offset="100%" stopColor="#1A73E8" />
        </linearGradient>
      </defs>
      {/* Cloud storage body */}
      <path
        d="M8.75 26H23.75A6 6 0 0 0 23.75 14A8 8 0 0 0 7.8 13.07A6.5 6.5 0 0 0 8.75 26Z"
        fill={`url(#${gradId})`}
      />
      {/* Telegram paper plane */}
      <path
        d="M22.5 12.1L9.2 17.25c-.55.22-.53 1 .03 1.18l3.55 1.12 1.24 3.55c.17.48.78.6 1.12.23l1.72-1.82 2.9 2.1c.48.35 1.16.09 1.28-.49l2.08-10.1c.13-.63-.46-1.15-1.06-.92Z"
        fill="#FFFFFF"
      />
      {/* Inner wing fold */}
      <path
        d="M20.35 14.25L12.78 19.55l1.24 3.55.44-2.55 5.89-6.3Z"
        fill="#C6E7FF"
      />
      <path
        d="M14.02 23.1l2.84-1.59-2.4-.96-.44 2.55Z"
        fill="#93D2FC"
      />
    </svg>
  )
}

export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <BrandMark size={size === 'lg' ? 36 : 26} />
      <span
        className={clsx(
          'font-normal tracking-tight text-[var(--muted)]',
          size === 'lg' ? 'text-2xl' : 'text-[19px]',
        )}
      >
        TDrive
      </span>
    </div>
  )
}

/**
 * Google Drive semantic file-type icons.
 * Folders use neutral slate (switching to Google Blue when active);
 * files use compact, unmistakable Google semantic colored tiles so large
 * directories can be scanned in a glance.
 */
export function EntryIcon({
  name,
  mime,
  isDir,
  size = 19,
  active = false,
}: {
  name: string
  mime?: string
  isDir: boolean
  size?: number
  active?: boolean
}) {
  if (isDir) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={clsx(
          'shrink-0 transition-colors',
          active ? 'text-[var(--primary)]' : 'text-[#5f6368] dark:text-[#c4c7c5]',
        )}
      >
        <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z" />
      </svg>
    )
  }

  const kind = kindOf(name, mime)

  switch (kind) {
    case 'image':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#d93025] dark:fill-[#ee675c]" />
          <circle cx="8.5" cy="9" r="1.7" className="fill-white dark:fill-[#131314]" />
          <path d="m5 17 4.2-4.5 3.1 3.2 2.4-2.4L19 17H5z" className="fill-white dark:fill-[#131314]" />
        </svg>
      )
    case 'video':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3.5" className="fill-[#ea4335] dark:fill-[#ee675c]" />
          <path d="m10 9 5.5 3-5.5 3V9z" className="fill-white dark:fill-[#131314]" />
        </svg>
      )
    case 'pdf':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#d93025] dark:fill-[#f28b82]" />
          <text
            x="12"
            y="14.7"
            textAnchor="middle"
            fontSize="7"
            fontWeight="700"
            fontFamily="sans-serif"
            className="fill-white dark:fill-[#131314]"
          >
            PDF
          </text>
        </svg>
      )
    case 'sheet':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#188038] dark:fill-[#81c995]" />
          <path
            d="M7 9h10M7 13h10M7 17h10M11.5 9v8"
            strokeWidth="1.5"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'doc':
    case 'markdown':
    case 'text':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#1a73e8] dark:fill-[#8ab4f8]" />
          <path
            d="M7 9h10M7 13h10M7 17h6"
            strokeWidth="1.65"
            strokeLinecap="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'code':
    case 'subtitle':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#1a73e8] dark:fill-[#8ab4f8]" />
          <path
            d="m9.5 9-3 3 3 3M14.5 9l3 3-3 3"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'audio':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#f9ab00] dark:fill-[#fdd663]" />
          <path
            d="M11 16.5a2 2 0 1 1-2-2 2 2 0 0 1 2 2zm0 0V8.5l6-1.5v7.5a2 2 0 1 1-2-2"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    case 'slides':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="2.5" width="18" height="19" rx="3.5" className="fill-[#f9ab00] dark:fill-[#fdd663]" />
          <rect x="7" y="8" width="10" height="7" rx="1" strokeWidth="1.6" className="stroke-white dark:stroke-[#131314]" />
        </svg>
      )
    case 'archive':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3.5" className="fill-[#5f6368] dark:fill-[#9aa0a6]" />
          <path
            d="M12 6v2M12 10v2M12 14v3M10 17h4"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="stroke-white dark:stroke-[#131314]"
          />
        </svg>
      )
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path
            d="M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4A1.5 1.5 0 0 1 6.5 2.5z"
            className="fill-[#747775] dark:fill-[#9aa0a6]"
          />
          <path d="M14 2.5v5h5" className="fill-[#bdc1c6] dark:fill-[#5f6368]" />
        </svg>
      )
  }
}
